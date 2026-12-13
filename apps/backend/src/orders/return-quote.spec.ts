import { Prisma } from '../generated/prisma/client';
import { returnPricing } from './return-quote';
import {
  activeRequest,
  requestDisplayStatus,
  type RequestState,
} from './order-request-state';
const d = (n: number) => new Prisma.Decimal(n);
describe('Return money policy and workflow projection', () => {
  const order = {
    subtotal: 30000,
    discount: 3000,
    vat: 2700,
    items: [
      { productId: 1, quantity: 2, lineTotal: 20000 },
      { productId: 2, quantity: 1, lineTotal: 10000 },
    ],
  };
  it('uses purchased line prices, discount and VAT; shipping is excluded', () => {
    expect(
      returnPricing(order, [])
        .quote([{ productId: 1, quantity: 1 }], d(40000))
        .toNumber(),
    ).toBe(9900);
  });
  it('caps credit at actual paid balance after earlier refunds', () => {
    expect(
      returnPricing(order, [])
        .quote([{ productId: 1, quantity: 1 }], d(5000))
        .toNumber(),
    ).toBe(5000);
  });
  it('has no rounding gain on repeated partial returns', () => {
    const odd = {
      subtotal: 3,
      discount: 0,
      vat: 1,
      items: [{ productId: 1, quantity: 3, lineTotal: 3 }],
    };
    expect(
      [0, 1, 2].reduce(
        (sum, q) =>
          sum +
          returnPricing(odd, [{ productId: 1, quantity: q }])
            .quote([{ productId: 1, quantity: 1 }], d(4))
            .toNumber(),
        0,
      ),
    ).toBe(4);
  });
  it('fails closed if the old monetary snapshot cannot be reconciled', () => {
    expect(() => returnPricing({ ...order, subtotal: 40000 }, [])).toThrow(
      'đối soát',
    );
  });
  it('keeps the order locked after money is refunded until goods/workflow are complete', () => {
    const state: RequestState = {
      version: 'CMID_REQUEST_V1',
      kind: 'CANCEL',
      phase: 'PROCESSING',
      items: [],
      originalStatus: 'PROCESSING',
      note: '',
      evidence: [],
      fingerprint: 'x',
      history: [],
    };
    const rows = [
      { status: 'COMPLETED', providerResponse: JSON.stringify(state) },
    ];
    expect(activeRequest(rows)).toBe(true);
    expect(requestDisplayStatus(rows, 'PROCESSING')).toBe('Đang hủy đơn');
  });
  it.each(['PENDING', 'APPROVED', 'PROCESSING'])('projects an active legacy refund %s without assuming goods were returned', (status) => {
    const rows = [{ status, providerResponse: null }];
    expect(activeRequest(rows)).toBe(true);
    expect(requestDisplayStatus(rows, 'COMPLETED')).toBe('Đang trả hàng / hoàn tiền');
  });
  it.each(['COMPLETED', 'REJECTED'])('does not project a closed legacy refund %s as active or returned', (status) => {
    expect(requestDisplayStatus([{ status, providerResponse: null }], 'COMPLETED')).toBeNull();
  });
});

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RequestReceiptCard } from "../src/views/pages/admin/RequestReceiptCard";
import {
  receiveRequestItems,
  type RequestDetail,
} from "../src/services/order-requests.service";

vi.mock("../src/controllers/state/useQuanTriAuth", () => ({
  useAdminAuth: () => ({
    adminUser: { permissions: ["order.update", "inventory.update"] },
  }),
}));
vi.mock("../src/services/showroom.service", () => ({
  getPublishedShowrooms: vi
    .fn()
    .mockResolvedValue([{ id: "s1", name: "Cửa hàng 1" }]),
}));
vi.mock("../src/services/order-requests.service", () => ({
  receiveRequestItems: vi.fn(),
}));

const detail: RequestDetail = {
  id: "R-1",
  orderId: "O-1",
  amount: 11000,
  reason: "Trả hàng",
  status: "APPROVED",
  requestedBy: "Khách",
  createdAt: "2026-12-13T00:00:00Z",
  paid: 11000,
  remainingRefund: 0,
  request: {
    kind: "RETURN",
    phase: "APPROVED",
    items: [{ productId: 7, quantity: 2 }],
    note: "",
    evidence: [],
    history: [],
  },
  order: {
    id: "O-1",
    customerName: "Khách",
    customerEmail: "",
    customerPhone: "",
    address: "",
    paymentMethod: "COD",
    paymentStatus: "PAID",
    status: "COMPLETED",
    total: 11000,
    refundedAmount: 0,
    items: [
      {
        productId: 7,
        productName: "Ghế",
        sku: "SKU-7",
        quantity: 3,
        unitPrice: 5000,
        unit: "cái",
        product: { images: [{ imageUrl: "/ghe.jpg" }] },
      },
    ],
  },
  receipt: {
    canCancel: false,
    requiresStockVerification: false,
    allocation: [{ productId: 7, storeId: "s1", quantity: 3 }],
    receipts: [],
    items: [
      {
        productId: 7,
        name: "Ghế",
        sku: "SKU-7",
        purchased: 3,
        returned: 0,
        remaining: 3,
      },
    ],
  },
  workflow: {
    goodsRequired: true,
    goodsReceived: false,
    hasReceivedItems: false,
    refundRequired: true,
    refundConfirmed: false,
    canComplete: false,
    canReject: true,
  },
};
const received: RequestDetail = {
  ...detail,
  request: { ...detail.request!, phase: "PROCESSING" },
  receipt: {
    ...detail.receipt!,
    items: [{ ...detail.receipt!.items[0], returned: 2, remaining: 1 }],
    receipts: [
      {
        key: "RQ-R-1-key",
        at: "2026-12-13T00:00:00Z",
        actorEmail: "admin",
        items: [
          { productId: 7, quantity: 2, storeId: "s1", condition: "SELLABLE" },
        ],
      },
    ],
  },
  workflow: {
    ...detail.workflow!,
    goodsReceived: true,
    hasReceivedItems: true,
    canReject: false,
  },
};
function Harness({ initial = detail }: { initial?: RequestDetail }) {
  const [current, setCurrent] = useState(initial);
  return (
    <RequestReceiptCard
      detail={current}
      onReceived={async (value) => setCurrent(value)}
      onBlockedChange={() => {}}
    />
  );
}
async function choose(label: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
beforeEach(() => {
  vi.mocked(receiveRequestItems).mockResolvedValue(received);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows requested products directly and locks receipt after confirmed success", async () => {
  render(<Harness />);
  expect(screen.getByText("Ghế")).toBeTruthy();
  expect(screen.getByText(/Đã mua: 3/).textContent).toContain("Yêu cầu trả: 2");
  expect(screen.queryByLabelText("Đơn hàng")).toBeNull();
  expect(screen.queryByLabelText("Sản phẩm")).toBeNull();
  expect(
    (
      screen.getByRole("button", {
        name: "Xác nhận nhận hàng",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Tăng thực nhận Ghế" }));
  fireEvent.click(screen.getByRole("button", { name: "Tăng thực nhận Ghế" }));
  await choose("Cửa hàng nhận lại", "Cửa hàng 1");
  await choose("Tình trạng sản phẩm", "Đủ điều kiện bán");
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhận hàng" }));
  await waitFor(() =>
    expect(receiveRequestItems).toHaveBeenCalledWith(
      "R-1",
      expect.objectContaining({
        items: [
          expect.objectContaining({
            productId: 7,
            quantity: 2,
            storeId: "s1",
            condition: "SELLABLE",
          }),
        ],
      }),
    ),
  );
  expect(await screen.findByText(/Đã nhận đủ sản phẩm/)).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Xác nhận nhận hàng" }),
  ).toBeNull();
  expect(screen.getByText(/Đã nhận: 2/)).toBeTruthy();
});

it("keeps an uncertain receipt identical on retry", async () => {
  vi.mocked(receiveRequestItems)
    .mockRejectedValueOnce(new Error("Mất kết nối"))
    .mockResolvedValueOnce(received);
  render(<Harness />);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Thực nhận Ghế" }), {
    target: { value: "2" },
  });
  await choose("Cửa hàng nhận lại", "Cửa hàng 1");
  await choose("Tình trạng sản phẩm", "Đủ điều kiện bán");
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhận hàng" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Thử lại nhận hàng" }),
  );
  await waitFor(() => expect(receiveRequestItems).toHaveBeenCalledTimes(2));
  expect(vi.mocked(receiveRequestItems).mock.calls[0][1]).toEqual(
    vi.mocked(receiveRequestItems).mock.calls[1][1],
  );
});

it("requires manual verification only when the backend says it is needed", async () => {
  render(
    <Harness
      initial={{
        ...detail,
        receipt: { ...detail.receipt!, requiresStockVerification: true },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Tăng thực nhận Ghế" }));
  await choose("Cửa hàng nhận lại", "Cửa hàng 1");
  await choose("Tình trạng sản phẩm", "Đủ điều kiện bán");
  const button = screen.getByRole("button", {
    name: "Xác nhận nhận hàng",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Đã kiểm tra số lượng/ }),
  );
  fireEvent.change(screen.getByLabelText("Căn cứ kiểm tra"), {
    target: { value: "Đã kiểm tra kho" },
  });
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  await waitFor(() =>
    expect(receiveRequestItems).toHaveBeenCalledWith(
      "R-1",
      expect.objectContaining({
        stockDeductionVerified: true,
        verificationNote: "Đã kiểm tra kho",
      }),
    ),
  );
});

it("supports multiple products and quantities with two decimal places", async () => {
  const multi: RequestDetail = {
    ...detail,
    request: {
      ...detail.request!,
      items: [...detail.request!.items, { productId: 8, quantity: 1.25 }],
    },
    order: {
      ...detail.order,
      items: [
        ...detail.order.items,
        {
          productId: 8,
          productName: "Đá",
          sku: "SKU-8",
          quantity: 2.5,
          unitPrice: 5000,
          unit: "m²",
        },
      ],
    },
    receipt: {
      ...detail.receipt!,
      items: [
        ...detail.receipt!.items,
        {
          productId: 8,
          name: "Đá",
          sku: "SKU-8",
          purchased: 2.5,
          returned: 0,
          remaining: 2.5,
        },
      ],
    },
  };
  render(<Harness initial={multi} />);
  fireEvent.change(screen.getByRole("spinbutton", { name: "Thực nhận Ghế" }), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Thực nhận Đá" }), {
    target: { value: "0.25" },
  });
  await choose("Cửa hàng nhận lại", "Cửa hàng 1");
  await choose("Tình trạng sản phẩm", "Đủ điều kiện bán");
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhận hàng" }));
  await waitFor(() =>
    expect(receiveRequestItems).toHaveBeenCalledWith(
      "R-1",
      expect.objectContaining({
        items: [
          expect.objectContaining({ productId: 7, quantity: 1 }),
          expect.objectContaining({ productId: 8, quantity: 0.25 }),
        ],
      }),
    ),
  );
});

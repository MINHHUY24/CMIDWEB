import { ApiError } from "../src/services/api";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OrderRequestsPanel } from "../src/views/components/orders/OrderRequestsPanel";
import { OrderRequestsPage } from "../src/views/pages/admin/OrderRequestsPage";
import type { AdminOrder } from "../src/models/admin-workspace";
import * as service from "../src/services/order-requests.service";
vi.mock("../src/services/order-requests.service", async (original) => ({
  ...(await original<typeof service>()),
  getOrderRequests: vi.fn(),
  getRequestOptions: vi.fn(),
  getOrderRequest: vi.fn(),
  createOrderRequest: vi.fn(),
  cancelUnpaidOrder: vi.fn(),
  processOrderRequest: vi.fn(),
}));
vi.mock("../src/controllers/state/useQuanTriAuth", () => ({
  useAdminAuth: () => ({
    adminUser: {
      permissions: [
        "order.view",
        "order.update",
        "payment.update",
        "inventory.view",
        "inventory.update",
      ],
    },
  }),
}));
vi.mock("../src/views/pages/admin/RequestReceiptCard", () => ({
  RequestReceiptCard: () => <p>Biểu mẫu xác nhận nhận hàng</p>,
}));
const order = {
  id: "CMID-TEST",
  status: "Hoàn thành",
  customer: "Khách thử",
  items: [],
  total: 22000,
} as unknown as AdminOrder;
const options: service.RequestOptions = {
  paid: 22000,
  refunded: 0,
  remainingRefund: 22000,
  locked: false,
  canCancelDirect: false,
  canRequestCancel: false,
  canRequestReturn: true,
  returnPricing: { subtotal: 20000, goods: 22000, returnedValue: 0 },
  items: [
    {
      productId: 1,
      name: "Bàn thử",
      sku: "SKU-TEST",
      price: 10000,
      lineTotal: 20000,
      quantity: 2,
      remaining: 2,
      unit: "cái",
      image: "",
    },
  ],
};
const record: service.OrderRequest = {
  id: "REF-TEST",
  orderId: order.id,
  amount: 11000,
  reason: "Hàng cần trả",
  status: "PENDING",
  requestedBy: "test@example.test",
  createdAt: "2026-12-13T01:00:00.000Z",
  order: { customerName: "Khách thử" },
  request: {
    kind: "RETURN",
    phase: "PENDING",
    items: [{ productId: 1, quantity: 1 }],
    goodsRefund: 11000,
    shippingRefund: 0,
    note: "Ghi chú khách",
    evidence: [],
    history: [],
  },
};
const detail: service.RequestDetail = {
  ...record,
  paid: 22000,
  remainingRefund: 11000,
  receipt: null,
  order: {
    id: order.id,
    customerName: "Khách thử",
    customerEmail: "customer@example.test",
    customerPhone: "0909000000",
    address: "Địa chỉ",
    paymentMethod: "COD",
    paymentStatus: "PAID",
    status: "COMPLETED",
    total: 22000,
    refundedAmount: 0,
    items: [
      {
        productId: 1,
        productName: "Bàn thử",
        sku: "SKU-TEST",
        quantity: 2,
        unitPrice: 10000,
      },
    ],
  },
};
beforeEach(() => {
  vi.mocked(service.getOrderRequests).mockResolvedValue([]);
  vi.mocked(service.getRequestOptions).mockResolvedValue(options);
  vi.mocked(service.getOrderRequest).mockResolvedValue(detail);
  vi.mocked(service.createOrderRequest).mockResolvedValue(record);
  vi.mocked(service.processOrderRequest).mockResolvedValue(detail);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("Order requests across customer and admin", () => {
  it("filters requests with the request type dropdown", async () => {
    vi.mocked(service.getOrderRequests).mockResolvedValue([
      record,
      {
        ...record,
        id: "REF-CANCEL",
        request: { ...record.request!, kind: "CANCEL" },
      },
    ]);
    render(
      <MemoryRouter>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("REF-CANCEL")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Loại yêu cầu" }));
    fireEvent.click(await screen.findByRole("option", { name: "Trả hàng" }));
    expect(screen.getByText("REF-TEST")).toBeTruthy();
    expect(screen.queryByText("REF-CANCEL")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Loại yêu cầu" }).textContent,
    ).toContain("Trả hàng");
  });

  it("filters requests by a selected calendar range and clears it", async () => {
    const today = new Date();
    const prefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
    vi.mocked(service.getOrderRequests).mockResolvedValue([
      { ...record, id: "REF-INSIDE", createdAt: `${prefix}-12T12:00:00.000Z` },
      { ...record, id: "REF-OUTSIDE", createdAt: `${prefix}-20T12:00:00.000Z` },
    ]);
    render(
      <MemoryRouter>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("REF-OUTSIDE")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thời gian" }));
    const calendar = screen.getByRole("dialog", {
      name: "Chọn khoảng thời gian",
    });
    const monthYear = `${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
    fireEvent.click(
      within(calendar).getByRole("button", { name: `Ngày 15/${monthYear}` }),
    );
    expect(screen.getByText("REF-OUTSIDE")).toBeTruthy();
    fireEvent.click(
      within(calendar).getByRole("button", { name: `Ngày 10/${monthYear}` }),
    );
    expect(screen.getByText("REF-INSIDE")).toBeTruthy();
    expect(screen.queryByText("REF-OUTSIDE")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: `10/${monthYear} – 15/${monthYear}` }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(screen.getByText("REF-OUTSIDE")).toBeTruthy();
  });

  it("distinguishes an unavailable backend route from an empty list and retries the real API", async () => {
    vi.mocked(service.getOrderRequests)
      .mockRejectedValueOnce(
        new ApiError("Cannot GET /api/order-requests/admin", 404),
      )
      .mockResolvedValue([record]);
    render(
      <MemoryRouter initialEntries={["/admin?view=returns"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Backend đang kết nối chưa có API/)).toBeTruthy();
    expect(screen.queryByText("Không có yêu cầu phù hợp.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Tất cả (0)" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại kết nối" }));
    expect(
      await screen.findByRole("button", { name: "Chi tiết yêu cầu REF-TEST" }),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("customer selects actual purchased quantity, sees VAT estimate and sends no client money amount", async () => {
    render(<OrderRequestsPanel order={order} scope="me" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Yêu cầu trả hàng" }),
    );
    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByLabelText("Số lượng trả (còn 2)"), {
      target: { value: "1" },
    });
    expect(
      within(modal).getByText(/Tiền hàng dự kiến hoàn: 11.000/),
    ).toBeTruthy();
    fireEvent.change(within(modal).getByLabelText("Lý do trả hàng"), {
      target: { value: "Không phù hợp" },
    });
    fireEvent.click(within(modal).getByRole("button", { name: "Gửi yêu cầu" }));
    await waitFor(() =>
      expect(service.createOrderRequest).toHaveBeenCalledWith(
        "me",
        order.id,
        expect.objectContaining({
          kind: "RETURN",
          items: [{ productId: 1, quantity: 1 }],
          reason: "Không phù hợp",
        }),
      ),
    );
    expect(
      vi.mocked(service.createOrderRequest).mock.calls[0][2],
    ).not.toHaveProperty("amount");
  });
  it("customer direct cancellation requires reason and uses the dedicated cancellation API", async () => {
    vi.mocked(service.getRequestOptions).mockResolvedValue({
      ...options,
      paid: 0,
      remainingRefund: 0,
      canCancelDirect: true,
      canRequestCancel: true,
      canRequestReturn: false,
    });
    render(<OrderRequestsPanel order={order} scope="me" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Hủy đơn hàng" }),
    );
    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByLabelText("Lý do hủy đơn"), {
      target: { value: "Không cần nữa" },
    });
    fireEvent.click(
      within(modal).getByRole("button", { name: "Xác nhận hủy đơn" }),
    );
    await waitFor(() =>
      expect(service.cancelUnpaidOrder).toHaveBeenCalledWith(
        order.id,
        "Không cần nữa",
      ),
    );
  });
  it("retains the idempotency payload after an uncertain connection failure", async () => {
    vi.mocked(service.createOrderRequest)
      .mockRejectedValueOnce(new Error("Mất kết nối"))
      .mockResolvedValueOnce(record);
    render(<OrderRequestsPanel order={order} scope="me" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Tạo yêu cầu hoàn tiền" }),
    );
    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByLabelText("Lý do chỉ hoàn tiền"), {
      target: { value: "Đối soát" },
    });
    fireEvent.click(within(modal).getByRole("button", { name: "Gửi yêu cầu" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Thử lại cùng yêu cầu" }),
    );
    await waitFor(() =>
      expect(service.createOrderRequest).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(service.createOrderRequest).mock.calls[0]).toEqual(
      vi.mocked(service.createOrderRequest).mock.calls[1],
    );
  });
  it("order detail offers navigation, never approval or receiving, and honors read-only staff", async () => {
    vi.mocked(service.getOrderRequests).mockResolvedValue([record]);
    vi.mocked(service.getRequestOptions).mockResolvedValue({
      ...options,
      locked: true,
    });
    const open = vi.fn();
    render(
      <OrderRequestsPanel order={order} scope="admin" onOpenRequest={open} />,
    );
    const toggle = screen.getByRole("button", { name: "Hủy đơn, trả hàng và hoàn tiền" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    fireEvent.click(
      await screen.findByRole("button", { name: /Xem chi tiết yêu cầu/ }),
    );
    expect(open).toHaveBeenCalledWith(record.id);
    expect(screen.queryByRole("button", { name: "Phê duyệt" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Xác nhận nhận hàng" }),
    ).toBeNull();
  });
  it("still shows a legacy request when loading its stock options fails", async () => {
    vi.mocked(service.getOrderRequests).mockResolvedValue([
      { ...record, request: null },
    ]);
    vi.mocked(service.getRequestOptions).mockRejectedValue(
      new Error("Không tải được thông tin kho"),
    );
    const open = vi.fn();
    render(
      <OrderRequestsPanel order={order} scope="admin" onOpenRequest={open} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hủy đơn, trả hàng và hoàn tiền" }));
    expect(await screen.findByText("Mã yêu cầu: REF-TEST")).toBeTruthy();
    expect(screen.getByText("Hoàn tiền")).toBeTruthy();
    expect(screen.getByText("Chờ duyệt")).toBeTruthy();
    expect(screen.getByText(/Ngày tạo:/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Xem chi tiết yêu cầu/ }),
    );
    expect(open).toHaveBeenCalledWith(record.id);
    expect(
      screen.queryByRole("button", { name: "Tạo yêu cầu hoàn tiền" }),
    ).toBeNull();
  });
  it("returns page uses real rows, filters by type, and opens processing in its own dialog", async () => {
    vi.mocked(service.getOrderRequests).mockResolvedValue([record]);
    render(
      <MemoryRouter initialEntries={["/admin?view=returns"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Chi tiết yêu cầu REF-TEST" }),
    );
    const modal = await screen.findByRole("dialog");
    expect(await within(modal).findByText(/Ghi chú khách/)).toBeTruthy();
    fireEvent.click(
      within(modal).getByRole("button", { name: "Phê duyệt yêu cầu" }),
    );
    await waitFor(() =>
      expect(service.processOrderRequest).toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({ action: "APPROVE", shippingRefundAmount: 0 }),
      ),
    );
  });
  it("approves an unclassified return in one step with a sensible editable quantity", async () => {
    vi.mocked(service.getOrderRequest).mockResolvedValue({
      ...detail,
      request: null,
      unrefundedAmount: 22000,
      currentRequestAmount: 11000,
      availableForNewRequests: 11000,
      receipt: {
        canCancel: false,
        requiresStockVerification: true,
        allocation: [],
        receipts: [],
        items: [
          {
            productId: 1,
            name: "Bàn thử",
            sku: "SKU-TEST",
            purchased: 2,
            returned: 0,
            remaining: 2,
          },
        ],
      },
    });
    render(
      <MemoryRouter initialEntries={["/admin?view=returns&request=REF-TEST"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    const modal = await screen.findByRole("dialog");
    fireEvent.click(
      await within(modal).findByRole("button", { name: "Phê duyệt yêu cầu" }),
    );
    expect(
      await within(modal).findByText(
        "Chọn hình thức xử lý trước khi phê duyệt.",
      ),
    ).toBeTruthy();
    fireEvent.click(
      within(modal).getByRole("radio", { name: /Trả hàng và hoàn tiền/ }),
    );
    const quantity = within(modal).getByRole("spinbutton", {
      name: "Số lượng trả Bàn thử",
    }) as HTMLInputElement;
    expect(quantity.value).toBe("1");
    fireEvent.change(quantity, { target: { value: "01" } });
    expect(quantity.value).toBe("1");
    fireEvent.click(
      within(modal).getByRole("button", { name: "Tăng số lượng trả Bàn thử" }),
    );
    expect(quantity.value).toBe("2");
    fireEvent.click(
      within(modal).getByRole("button", { name: "Phê duyệt yêu cầu" }),
    );
    await waitFor(() =>
      expect(service.processOrderRequest).toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({
          action: "APPROVE",
          legacyKind: "RETURN",
          legacyItems: [{ productId: 1, quantity: 2 }],
          note: "",
        }),
      ),
    );
    expect(within(modal).queryByText("Đối soát yêu cầu cũ")).toBeNull();
  });
  it("approves an unclassified refund without requiring stock details or a note", async () => {
    vi.mocked(service.getOrderRequest).mockResolvedValue({
      ...detail,
      request: null,
      receipt: null,
    });
    render(
      <MemoryRouter initialEntries={["/admin?view=returns&request=REF-TEST"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    const modal = await screen.findByRole("dialog");
    fireEvent.click(
      await within(modal).findByRole("radio", { name: /Chỉ hoàn tiền/ }),
    );
    fireEvent.click(
      within(modal).getByRole("button", { name: "Phê duyệt yêu cầu" }),
    );
    await waitFor(() =>
      expect(service.processOrderRequest).toHaveBeenCalledWith(
        record.id,
        expect.objectContaining({
          action: "APPROVE",
          legacyKind: "REFUND_ONLY",
          legacyItems: [],
          note: "",
        }),
      ),
    );
  });
  it("does not display receiving before approval, and requires proof for refund confirmation", async () => {
    vi.mocked(service.getOrderRequest).mockResolvedValue({
      ...detail,
      request: { ...record.request!, phase: "APPROVED" },
    });
    render(
      <MemoryRouter initialEntries={["/admin?view=returns&request=REF-TEST"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    const modal = await screen.findByRole("dialog");
    const refund = await within(modal).findByRole("button", {
      name: "Xác nhận hoàn tiền",
    });
    expect((refund as HTMLButtonElement).disabled).toBe(true);
    expect(service.processOrderRequest).not.toHaveBeenCalled();
  });
  it("locks rejection after goods are received and only enables completion when backend permits", async () => {
    vi.mocked(service.getOrderRequest).mockResolvedValue({
      ...detail,
      request: { ...record.request!, phase: "PROCESSING" },
      workflow: {
        goodsRequired: true,
        goodsReceived: true,
        hasReceivedItems: true,
        refundRequired: true,
        refundConfirmed: false,
        canComplete: false,
        canReject: false,
      },
    });
    render(
      <MemoryRouter initialEntries={["/admin?view=returns&request=REF-TEST"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    const modal = await screen.findByRole("dialog");
    const finish = await within(modal).findByRole("button", {
      name: "Hoàn tất yêu cầu",
    });
    expect((finish as HTMLButtonElement).disabled).toBe(true);
    expect(within(modal).queryByRole("button", { name: "Từ chối" })).toBeNull();
    expect(within(modal).getByLabelText("Tiến độ yêu cầu")).toBeTruthy();
  });
  it("allows completion for a refund-only request after confirmation and hides receiving", async () => {
    vi.mocked(service.getOrderRequest).mockResolvedValue({
      ...detail,
      request: {
        ...record.request!,
        kind: "REFUND_ONLY",
        phase: "PROCESSING",
        moneyConfirmed: {
          at: "2026-12-13T01:00:00Z",
          actor: "CMID",
          proof: "GD-123",
        },
      },
      workflow: {
        goodsRequired: false,
        goodsReceived: true,
        hasReceivedItems: false,
        refundRequired: true,
        refundConfirmed: true,
        canComplete: true,
        canReject: false,
      },
    });
    render(
      <MemoryRouter initialEntries={["/admin?view=returns&request=REF-TEST"]}>
        <OrderRequestsPage />
      </MemoryRouter>,
    );
    const modal = await screen.findByRole("dialog");
    expect(
      (
        (await within(modal).findByRole("button", {
          name: "Hoàn tất yêu cầu",
        })) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(within(modal).queryByText("Biểu mẫu xác nhận nhận hàng")).toBeNull();
    expect(within(modal).getByText(/GD-123/)).toBeTruthy();
  });
});

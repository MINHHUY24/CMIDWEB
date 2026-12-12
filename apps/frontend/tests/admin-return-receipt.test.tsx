import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminOrder } from "../src/models/admin-workspace";
import { AdminReturnReceipt } from "../src/views/pages/admin/NhanHangTraQuanTri";
import * as service from "../src/services/order.service";

vi.mock("../src/controllers/state/useQuanTriAuth", () => ({
  useAdminAuth: () => ({
    adminUser: {
      permissions: [
        "order.view",
        "order.update",
        "inventory.view",
        "inventory.update",
      ],
    },
  }),
}));
vi.mock("../src/services/showroom.service", () => ({
  getPublishedShowrooms: vi
    .fn()
    .mockResolvedValue([{ id: "s1", name: "Cửa hàng 1" }]),
}));
vi.mock("../src/services/order.service", () => ({
  getReturnReceiptSummary: vi.fn(),
  receiveReturnedItems: vi.fn(),
  cancelOrderAfterReturn: vi.fn(),
}));

const order = { id: "ORDER-1", customer: "Khách" } as AdminOrder;
const summary = {
  canCancel: false,
  allocation: [{ productId: 7, storeId: "s1", quantity: 3 }],
  items: [
    {
      productId: 7,
      name: "Ghế",
      sku: "SKU-7",
      purchased: 3,
      returned: 1,
      remaining: 2,
    },
  ],
  receipts: [],
};
beforeEach(() => {
  vi.mocked(service.getReturnReceiptSummary).mockResolvedValue(summary);
  vi.mocked(service.receiveReturnedItems).mockResolvedValue(summary);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Nhận hàng trả", () => {
  it("shows quantities and submits damaged goods without treating them as sellable", async () => {
    render(<AdminReturnReceipt orders={[order]} />);
    fireEvent.change(screen.getByLabelText("Đơn hàng"), {
      target: { value: "ORDER-1" },
    });
    expect(
      await screen.findByRole("cell", { name: "Ghế (SKU-7)" }),
    ).toBeTruthy();
    expect(screen.getByText("Còn được trả")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Sản phẩm"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Số lượng thực nhận"), {
      target: { value: "1" },
    });
    await waitFor(() => expect(screen.getByText("Cửa hàng 1")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cửa hàng nhận lại"), {
      target: { value: "s1" },
    });
    fireEvent.change(screen.getByLabelText("Tình trạng hàng hóa"), {
      target: { value: "DAMAGED" },
    });
    fireEvent.change(screen.getByLabelText("Ghi chú"), {
      target: { value: "Vỡ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhận hàng" }));
    await waitFor(() =>
      expect(service.receiveReturnedItems).toHaveBeenCalledWith(
        "ORDER-1",
        expect.objectContaining({
          items: [
            {
              productId: 7,
              quantity: 1,
              storeId: "s1",
              condition: "DAMAGED",
              note: "Vỡ",
            },
          ],
        }),
      ),
    );
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("retries the same receipt after an uncertain failure", async () => {
    vi.mocked(service.receiveReturnedItems)
      .mockRejectedValueOnce(new Error("Mất kết nối"))
      .mockResolvedValueOnce(summary);
    render(<AdminReturnReceipt orders={[order]} />);
    fireEvent.change(screen.getByLabelText("Đơn hàng"), {
      target: { value: "ORDER-1" },
    });
    await screen.findByRole("cell", { name: "Ghế (SKU-7)" });
    fireEvent.change(screen.getByLabelText("Sản phẩm"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Số lượng thực nhận"), {
      target: { value: "1" },
    });
    await waitFor(() => expect(screen.getByText("Cửa hàng 1")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Cửa hàng nhận lại"), {
      target: { value: "s1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhận hàng" }));
    const retry = await screen.findByRole("button", {
      name: "Thử lại cùng biên nhận",
    });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(service.receiveReturnedItems).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(service.receiveReturnedItems).mock.calls[0][1]).toEqual(
      vi.mocked(service.receiveReturnedItems).mock.calls[1][1],
    );
  });
});

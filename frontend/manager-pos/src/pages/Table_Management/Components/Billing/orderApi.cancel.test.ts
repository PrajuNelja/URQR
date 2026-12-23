import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelOrder } from "./orderApi";
const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("../../../../lib/apiClient", () => ({ apiClient: { post } }));
vi.mock("../../../../lib/bridge/bridgeClient", () => ({ isTauriRuntime: () => false }));

const timestamp = "2026-12-03T06:00:00Z";
const cancelled = {
  id: "order-1", orderNumber: "ORD-1", status: "CANCELLED", paymentStatus: "PAID",
  subtotal: 100, discountTotal: 0, taxTotal: 0, grandTotal: 100,
  createdBy: "cashier-1", createdAt: timestamp, updatedAt: timestamp,
  cancelReason: "Duplicate", cancelledAt: timestamp, refundStatus: "REFUNDED", refundedAmount: 100,
  items: [{id:"line-1", menuItemId:"menu-1", name:"Tea", price:100, quantity:1, discount:0, cgst:0, sgst:0, vat:0, lineTotal:100}],
};
beforeEach(() => { post.mockReset(); });
describe("Cancel order API", () => {
  it("sends the cancellation request and returns the validated 200 response", async () => {
    post.mockResolvedValue({status:200,data:cancelled});
    await expect(cancelOrder("order-1", " Duplicate ", true)).resolves.toEqual(cancelled);
    expect(post).toHaveBeenCalledWith("/orders/order-1/cancel", {reason:"Duplicate", refundConfirmed:true});
  });
  it.each([400,403,409])("preserves the original HTTP %s error", async (status) => {
    const error = {response:{status,data:{message:"Rejected"}}};
    post.mockRejectedValue(error);
    await expect(cancelOrder("order-1", "Duplicate", false)).rejects.toBe(error);
  });
  it("rejects an empty reason before sending a request", async () => {
    await expect(cancelOrder("order-1", "   ", false)).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
  it("supports cancelling an open unpaid order with refundStatus NONE and trims 500-char padded reasons", async () => {
    const exact500 = "x".repeat(500);
    const unpaidCancelled = {
      ...cancelled,
      paymentStatus: "UNPAID" as const,
      cancelReason: exact500,
      refundStatus: "NONE" as const,
      refundedAmount: 0,
    };
    post.mockResolvedValue({ status: 200, data: unpaidCancelled });

    await expect(
      cancelOrder("order-1", `  ${exact500}  `, false),
    ).resolves.toEqual(unpaidCancelled);
    expect(post).toHaveBeenCalledWith("/orders/order-1/cancel", {
      reason: exact500,
      refundConfirmed: false,
    });
  });

  it("sends noRefund=true when cancelling a PAID order without refund", async () => {
    const noRefundCancelled = {
      ...cancelled,
      refundStatus: "NONE" as const,
      refundedAmount: 0,
    };
    post.mockResolvedValue({ status: 200, data: noRefundCancelled });
    await expect(
      cancelOrder("order-1", "No refund policy", false, true),
    ).resolves.toEqual(noRefundCancelled);
    expect(post).toHaveBeenCalledWith("/orders/order-1/cancel", {
      reason: "No refund policy",
      refundConfirmed: false,
      noRefund: true,
    });
  });

  it("rejects an unconfirmed cancellation response", async () => {
    post.mockResolvedValue({status:200,data:{...cancelled,status:"OPEN"}});
    await expect(cancelOrder("order-1", "Duplicate", true)).rejects.toThrow("Unexpected cancellation response");
  });
});

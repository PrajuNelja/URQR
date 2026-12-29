import { describe, expect, it, vi } from "vitest";
import { dispatchClaimedKot } from "./routedPrintDispatcher";
import type { RoutedKotResponse } from "./routedPrintClient";

const id = "a".repeat(64);
const job = {
  jobId: id,
  request: {
    action: "print", documentType: "kot", orderId: "order-101", tenantId: "hotel-a",
    printJobId: id, printerId: "printer-a", stationId: "GRILL",
    timestamp: "2026-12-29T08:00:00Z", openCashDrawer: false,
    store: { name: "Kitchen" },
    items: [{ id: "item-1", name: "Paneer Tikka", quantity: 1, unitPrice: 0, totalPrice: 0 }],
    taxes: { cgst: 0, sgst: 0, totalTax: 0 },
    totals: { subtotal: 0, tax: 0, grandTotal: 0 },
  },
};
const response: RoutedKotResponse = {
  orderId: "order-101", printJobId: id, printerId: "printer-a",
  status: "ROUTED_PENDING", success: false, queued: true,
};

function deps() {
  const controller = new AbortController();
  return { controller, signal: controller.signal, send: vi.fn(async () => response),
    acknowledge: vi.fn(async () => {}), };
}

describe("KOT dispatch integration", () => {
  it("acknowledges durable pending jobs without claiming they are printed", async () => {
    const d = deps();
    await dispatchClaimedKot(job, "hotel-a", d);
    expect(d.send).toHaveBeenCalledWith(expect.objectContaining({ printJobId: id, openCashDrawer: false }));
    expect(d.acknowledge).toHaveBeenCalledWith(id, "ROUTED_PENDING");
  });

  it("rejects a cross-tenant or mismatched job before transport", async () => {
    const d = deps();
    await expect(dispatchClaimedKot(job, "hotel-b", d)).rejects.toThrow("tenant or KOT identity");
    await expect(dispatchClaimedKot({ ...job, jobId: "b".repeat(64) }, "hotel-a", d)).rejects.toThrow();
    expect(d.send).not.toHaveBeenCalled();
    expect(d.acknowledge).not.toHaveBeenCalled();
  });

  it("leaves an uncertain transport failure unacknowledged", async () => {
    const d = deps();
    d.send.mockRejectedValueOnce(new Error("Disconnected"));
    await expect(dispatchClaimedKot(job, "hotel-a", d)).rejects.toThrow("Disconnected");
    expect(d.acknowledge).not.toHaveBeenCalled();
  });

  it("does not acknowledge a contradictory success status", async () => {
    const d = deps();
    d.send.mockResolvedValueOnce({ ...response, status: "ROUTED_SENT", success: false });
    await expect(dispatchClaimedKot(job, "hotel-a", d)).rejects.toThrow("Unrecognized");
    expect(d.acknowledge).not.toHaveBeenCalled();
  });

  it("does not send after shutdown", async () => {
    const d = deps();
    d.controller.abort();
    await dispatchClaimedKot(job, "hotel-a", d);
    expect(d.send).not.toHaveBeenCalled();
    expect(d.acknowledge).not.toHaveBeenCalled();
  });
});

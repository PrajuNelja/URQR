// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReceiptData } from "../Types/billing.types";
import { useReceiptReprint, type ReprintResult } from "./useReceiptReprint";

const mocks = vi.hoisted(() => ({
  printReceipt: vi.fn(),
  connect: vi.fn(),
  isTauriRuntime: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  auth: {
    accessToken: "token-1" as string | null,
    tenantId: "tenant-1" as string | null,
    user: { id: "cashier-1" },
  },
}));

vi.mock("../../../components/Notification/useNotification", () => ({
  useNotification: () => ({ success: mocks.success, info: mocks.info, error: mocks.error }),
}));
vi.mock("../../../lib/authStore", () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof mocks.auth) => unknown) => selector(mocks.auth),
    { getState: () => ({ ...mocks.auth, user: { ...mocks.auth.user } }) },
  ),
}));
vi.mock("../../../lib/bridge/bridgeClient", () => ({
  bridgeClient: { connect: mocks.connect },
  isTauriRuntime: mocks.isTauriRuntime,
}));
vi.mock("./useBridgeHeartbeat", () => ({
  useBridgeHeartbeat: () => ({ printReceipt: mocks.printReceipt }),
}));

const receipt: ReceiptData = {
  orderId: "ORD-123",
  date: "03 Dec 2026",
  time: "12:30 pm",
  items: [{ name: "Coffee", price: 100, quantity: 1 }],
  subtotal: 100,
  taxRate: 0,
  tax: 5,
  total: 105,
  paymentMethod: "Cash",
  backendReceipt: {
    id: "receipt-1",
    receiptNumber: "RCP-123",
    orderId: "order-1",
    createdAt: "2026-12-03T07:00:00Z",
    snapshot: {
      hotelName: "Test Hotel",
      currency: "INR",
      receiptDetails: {},
      orderNumber: "ORD-123",
      items: [{ name: "Coffee", price: 100, quantity: 1, discount: 0, cgst: 2.5, sgst: 2.5, vat: 0, lineTotal: 105 }],
      subtotal: 100,
      discountTotal: 0,
      taxTotal: 5,
      grandTotal: 105,
      paidAt: "2026-12-03T07:00:00Z",
    },
  },
};

const acceptedResponse = { success: true, orderId: "ORD-123", status: "PRINTER_READY" };

describe("useReceiptReprint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.accessToken = "token-1";
    mocks.auth.tenantId = "tenant-1";
    mocks.auth.user = { id: "cashier-1" };
    mocks.isTauriRuntime.mockReturnValue(true);
    mocks.connect.mockResolvedValue(undefined);
    mocks.printReceipt.mockResolvedValue(acceptedResponse);
  });
  afterEach(cleanup);

  it.each(["Cash", "UPI", "Card"])("reprints a confirmed %s receipt without opening the drawer", async (paymentMethod) => {
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => {
      expect(await result.current.reprintReceipt({ ...receipt, paymentMethod })).toBe("accepted");
    });
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.printReceipt).toHaveBeenCalledTimes(1);
    expect(mocks.printReceipt).toHaveBeenCalledWith(expect.objectContaining({
      action: "reprint", openCashDrawer: false, orderId: "ORD-123",
      billNumber: "RCP-123", tenantId: "tenant-1", paymentMode: paymentMethod,
      totals: { subtotal: 100, discount: 0, tax: 5, grandTotal: 105 },
    }), expect.any(Number));
    expect(mocks.success).toHaveBeenCalledTimes(1);
    expect(result.current.isPrinting).toBe(false);
  });

  it("rejects missing or demo receipts for F9", async () => {
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => {
      expect(await result.current.reprintReceipt(null)).toBe("failed");
      expect(await result.current.reprintReceipt({ ...receipt, backendReceipt: undefined })).toBe("failed");
    });
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.printReceipt).not.toHaveBeenCalled();
  });

  it("preserves the manual demo reprint path in an authenticated session", async () => {
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => {
      expect(await result.current.reprintReceipt({ ...receipt, backendReceipt: undefined }, false)).toBe("accepted");
    });
    expect(mocks.printReceipt).toHaveBeenCalledWith(expect.objectContaining({ action: "reprint", openCashDrawer: false }), expect.any(Number));
  });

  it("rejects an unauthenticated session", async () => {
    mocks.auth.accessToken = null;
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => {
      expect(await result.current.reprintReceipt(receipt)).toBe("failed");
    });
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.printReceipt).not.toHaveBeenCalled();
  });

  it("does not dispatch if the authenticated session changes during bridge connection", async () => {
    mocks.connect.mockImplementationOnce(async () => { mocks.auth.accessToken = "token-2"; });
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => {
      expect(await result.current.reprintReceipt(receipt)).toBe("failed");
    });
    expect(mocks.printReceipt).not.toHaveBeenCalled();
  });

  it("prevents overlapping F9 and modal requests within one renderer", async () => {
    let finish!: (value: typeof acceptedResponse) => void;
    mocks.printReceipt.mockImplementationOnce(() => new Promise<typeof acceptedResponse>((resolve) => { finish = resolve; }));
    const first = renderHook(() => useReceiptReprint());
    const second = renderHook(() => useReceiptReprint());
    let pending!: Promise<ReprintResult>;
    await act(async () => { pending = first.result.current.reprintReceipt(receipt); });
    try {
      expect(first.result.current.isPrinting).toBe(true);
      await act(async () => {
        expect(await second.result.current.reprintReceipt(receipt)).toBe("busy");
      });
      expect(mocks.printReceipt).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => { finish(acceptedResponse); await pending; });
    }
    expect(first.result.current.isPrinting).toBe(false);
    await act(async () => { expect(await second.result.current.reprintReceipt(receipt)).toBe("accepted"); });
    expect(mocks.printReceipt).toHaveBeenCalledTimes(2);
  });

  it("reports a queued receipt without claiming printing completed", async () => {
    mocks.printReceipt.mockResolvedValueOnce({ success: true, status: "SPOOLED" });
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => { expect(await result.current.reprintReceipt(receipt)).toBe("queued"); });
    expect(mocks.info).toHaveBeenCalledWith("Receipt reprint queued.");
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it.each(["OFFLINE", "TIMEOUT"])("reports %s without automatic retry", async (status) => {
    mocks.printReceipt.mockResolvedValueOnce({ success: false, status });
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => { expect(await result.current.reprintReceipt(receipt)).toBe("failed"); });
    expect(mocks.printReceipt).toHaveBeenCalledTimes(1);
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining(status));
    expect(mocks.success).not.toHaveBeenCalled();
    expect(result.current.isPrinting).toBe(false);
  });

  it("reports bridge connection failure without dispatching a print", async () => {
    mocks.connect.mockRejectedValueOnce(new Error("Bridge unavailable"));
    const { result } = renderHook(() => useReceiptReprint());
    await act(async () => { expect(await result.current.reprintReceipt(receipt)).toBe("failed"); });
    expect(mocks.printReceipt).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("Bridge unavailable"));
    expect(result.current.isPrinting).toBe(false);
  });
});

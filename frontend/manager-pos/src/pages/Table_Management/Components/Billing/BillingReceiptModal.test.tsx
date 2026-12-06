// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";
import { BillingReceiptModal } from "./BillingReceiptModal";

const { printReceiptMock, auth } = vi.hoisted(() => ({
  printReceiptMock: vi.fn(),
  auth: {
    accessToken: "test-token" as string | null,
    tenantId: "tenant-1" as string | null,
    user: { id: "cashier-1" },
  },
}));

vi.mock("../../../../lib/authStore", () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof auth) => unknown) => selector(auth),
    { getState: () => ({ ...auth, user: { ...auth.user } }) },
  ),
}));

vi.mock("../../Hooks/useBridgeHeartbeat", () => ({
  useBridgeHeartbeat: () => ({ printReceipt: printReceiptMock }),
}));

const receipt = {
  orderId: "#DEMO-123",
  date: "25 Nov 2026",
  time: "1:30 pm",
  items: [{ name: "Coffee", price: 10, quantity: 1 }],
  subtotal: 10,
  taxRate: 5,
  tax: 0.5,
  total: 10.5,
  paymentMethod: "Cash",
  cashCollected: 15,
  change: 4.5,
};

function renderReceiptModal() {
  return render(
    <NotificationProvider>
      <BillingReceiptModal
        isOpen
        onClose={vi.fn()}
        receipt={receipt}
      />
    </NotificationProvider>,
  );
}

describe("BillingReceiptModal reprint", () => {
  beforeEach(() => {
    auth.accessToken = "test-token";
    auth.tenantId = "tenant-1";
    auth.user = { id: "cashier-1" };
    printReceiptMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    auth.accessToken = "test-token";
    auth.tenantId = "tenant-1";
  });

  it("dispatches a reprint and marks the displayed receipt after success", async () => {
    printReceiptMock.mockResolvedValue({
      success: true,
      orderId: receipt.orderId,
      status: "PRINTER_READY",
    });
    renderReceiptModal();

    fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

    await waitFor(() => {
      expect(printReceiptMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "reprint",
          openCashDrawer: false,
          orderId: receipt.orderId,
          tenantId: "tenant-1",
        }),
        expect.any(Number),
      );
    });
    expect(await screen.findByText("Receipt reprint accepted by the bridge.")).toBeTruthy();
    expect(screen.getByText("Receipt reprint")).toBeTruthy();
  });

  it("shows queued feedback for a spooled reprint without claiming it printed", async () => {
    printReceiptMock.mockResolvedValue({
      success: true,
      orderId: receipt.orderId,
      status: "SPOOLED",
    });
    renderReceiptModal();

    fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

    expect(await screen.findByText("Receipt reprint queued.")).toBeTruthy();
    expect(screen.queryByText("Receipt reprint")).toBeNull();
  });

  it("shows bridge failure feedback for an unsuccessful reprint", async () => {
    printReceiptMock.mockResolvedValue({
      success: false,
      orderId: receipt.orderId,
      status: "PRINTER_OFFLINE",
      message: "Printer offline",
    });
    renderReceiptModal();

    fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

    expect(
      await screen.findByText("Receipt reprint failed: Printer offline. Check the printer before retrying."),
    ).toBeTruthy();
  });

  it("does not dispatch without an authenticated tenant", async () => {
    auth.tenantId = null;
    renderReceiptModal();

    fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

    expect(
      await screen.findByText(
        "An authenticated session is required to reprint a receipt.",
      ),
    ).toBeTruthy();
    expect(printReceiptMock).not.toHaveBeenCalled();
  });

  it("dispatches a reprint for a live backendReceipt using verified snapshot totals", async () => {
    printReceiptMock.mockResolvedValue({
      success: true,
      orderId: "ORD-LIVE-1",
      status: "PRINTER_READY",
    });

    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderId: "ORD-LIVE-1",
            backendReceipt: {
              id: "rcp-1",
              receiptNumber: "RCP-LIVE-1",
              orderId: "order-live-1",
              createdAt: "2026-11-30T12:00:00Z",
              snapshot: {
                hotelName: "Grand Horizon Hotel & Restaurant",
                currency: "INR",
                receiptDetails: { address: "MG Road", phone: "080-12345" },
                orderNumber: "ORD-LIVE-1",
                items: [
                  {
                    name: "Masala Dosa",
                    price: 80,
                    quantity: 1,
                    discount: 0,
                    cgst: 2,
                    sgst: 2,
                    vat: 0,
                    lineTotal: 84,
                  },
                ],
                subtotal: 80,
                discountTotal: 0,
                taxTotal: 4,
                grandTotal: 84,
                paidAt: "2026-11-30T12:00:00Z",
              },
            },
          }}
        />
      </NotificationProvider>,
    );

    const button = screen.getByRole("button", { name: "Reprint receipt" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);

    await waitFor(() => {
      expect(printReceiptMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "reprint",
          openCashDrawer: false,
          orderId: "ORD-LIVE-1",
          billNumber: "RCP-LIVE-1",
          totals: { subtotal: 80, discount: 0, tax: 4, grandTotal: 84 },
          tenantId: "tenant-1",
        }),
        expect.any(Number),
      );
    });
    expect(await screen.findByText("Receipt reprint accepted by the bridge.")).toBeTruthy();
  });
});

describe("BillingReceiptModal payment method display", () => {
  afterEach(() => {
    cleanup();
  });

  it("displays Payment Mode: CASH with Cash Tendered and Change Due above footer and encodes full barcode without trailing payment summary text", () => {
    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "CASH",
            cashCollected: 15,
            change: 4.5,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Payment Mode")).toBeTruthy();
    expect(screen.getByText("CASH")).toBeTruthy();
    expect(screen.getByText("Cash Tendered")).toBeTruthy();
    expect(screen.getByText("₹15.00")).toBeTruthy();
    expect(screen.getByText("Change Due")).toBeTruthy();
    expect(screen.getByText("₹4.50")).toBeTruthy();
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
    expect(screen.queryByText(/^Payment: /)).toBeNull();

    const barcode = screen.getByRole("img", { name: "Order barcode #DEMO-123" });
    const payload = barcode.getAttribute("data-barcode-payload") ?? "";
    expect(payload).toContain("Hotel: Grand Horizon");
    expect(payload).toContain("Order: #DEMO-123");
    expect(payload).toContain("1. Coffee x1");
    expect(payload).toContain("Payment: CASH");
  });

  it("displays Payment Mode: UPI and hides Cash Tendered and Change Due", () => {
    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "UPI",
            cashCollected: undefined,
            change: undefined,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Payment Mode")).toBeTruthy();
    expect(screen.getByText("UPI")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
  });

  it("displays Payment Mode: CARD and hides Cash Tendered and Change Due", () => {
    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "CARD",
            cashCollected: undefined,
            change: undefined,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Payment Mode")).toBeTruthy();
    expect(screen.getByText("CARD")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
  });

  it("handles missing or invalid paymentMethod safely without Cash Tendered or Change Due", () => {
    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "WALLET",
            cashCollected: 15,
            change: 4.5,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Payment Mode")).toBeTruthy();
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
  });

  it("renders dynamic barcode on LiveBillingReceipt with hotel name, bill number, and items", () => {
    render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderId: "ORD-LIVE-2",
            paymentMethod: "UPI",
            backendReceipt: {
              id: "rcp-2",
              receiptNumber: "RCP-LIVE-2",
              orderId: "order-live-2",
              createdAt: "2026-12-06T12:00:00Z",
              snapshot: {
                hotelName: "Sunrise Bistro",
                currency: "INR",
                receiptDetails: { address: "Indiranagar", phone: "080-55555" },
                orderNumber: "ORD-LIVE-2",
                items: [
                  {
                    name: "Paneer Tikka",
                    price: 220,
                    quantity: 2,
                    discount: 0,
                    cgst: 5.5,
                    sgst: 5.5,
                    vat: 0,
                    lineTotal: 440,
                  },
                ],
                subtotal: 440,
                discountTotal: 0,
                taxTotal: 11,
                grandTotal: 451,
                paidAt: "2026-12-06T12:00:00Z",
              },
            },
          }}
        />
      </NotificationProvider>,
    );

    const barcode = screen.getByRole("img", { name: "Order barcode ORD-LIVE-2" });
    expect(barcode.tagName.toLowerCase()).toBe("svg");
    expect(barcode.querySelectorAll("rect").length).toBeGreaterThan(10);
    const payload = barcode.getAttribute("data-barcode-payload") ?? "";
    expect(payload).toContain("Hotel: Sunrise Bistro");
    expect(payload).toContain("Bill: RCP-LIVE-2");
    expect(payload).toContain("1. Paneer Tikka x2");
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
  });

  it("renders provided Transaction ID for non-cash receipts and avoids hardcoded UPI IDs on Card receipts", () => {
    const { rerender } = render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "CARD",
            transactionId: "CARDTXN9988",
            cashCollected: undefined,
            change: undefined,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Transaction ID")).toBeTruthy();
    expect(screen.getByText("CARDTXN9988")).toBeTruthy();

    rerender(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            paymentMethod: "CARD",
            cashCollected: undefined,
            change: undefined,
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.queryByText("UPI2611251516908421")).toBeNull();
  });
});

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
    expect(barcode.querySelectorAll("rect, path").length).toBeGreaterThan(1);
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

  it("displays Order Type: Takeaway for takeaway/parcel orders in both Receipt and LiveBillingReceipt", () => {
    const { rerender } = render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderType: "TAKEAWAY",
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Takeaway")).toBeTruthy();
    expect(screen.queryByText("Dine In")).toBeNull();

    rerender(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderType: "TAKEAWAY",
            backendReceipt: {
              id: "rcp-ta-1",
              receiptNumber: "RCP-TA-1",
              orderId: "order-ta-1",
              createdAt: "2026-12-21T10:00:00Z",
              snapshot: {
                hotelName: "Grand Horizon Hotel & Restaurant",
                currency: "INR",
                receiptDetails: { address: "MG Road", phone: "080-12345" },
                orderNumber: "ORD-TA-1",
                items: [
                  {
                    name: "Veg Roll",
                    price: 120,
                    quantity: 1,
                    discount: 0,
                    cgst: 3,
                    sgst: 3,
                    vat: 0,
                    lineTotal: 126,
                  },
                ],
                subtotal: 120,
                discountTotal: 0,
                taxTotal: 6,
                grandTotal: 126,
                paidAt: "2026-12-21T10:00:00Z",
              },
            },
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Takeaway")).toBeTruthy();
    expect(screen.queryByText("Dine In")).toBeNull();
  });

  it("clones active document stylesheets into the browser print window so printed receipt matches View Receipt", async () => {
    const styleEl = document.createElement("style");
    styleEl.textContent = ".urqr-test-receipt-style { letter-spacing: 0.06em; }";
    document.head.appendChild(styleEl);

    const linkEl = document.createElement("link");
    linkEl.rel = "stylesheet";
    linkEl.setAttribute("href", "/assets/billing-test.css");
    document.head.appendChild(linkEl);

    let writtenHtml = "";
    const fakeWin = {
      closed: false,
      document: {
        write: vi.fn((html: string) => {
          writtenHtml = html;
        }),
        close: vi.fn(),
      },
      addEventListener: vi.fn(),
      focus: vi.fn(),
      print: vi.fn(),
    };
    const openSpy = vi.spyOn(window, "open").mockReturnValue(fakeWin as unknown as Window);
    vi.stubEnv("MODE", "development");
    printReceiptMock.mockRejectedValue(new Error("Bridge offline"));

    try {
      render(
        <NotificationProvider>
          <BillingReceiptModal
            isOpen
            onClose={vi.fn()}
            receipt={{
              ...receipt,
              backendReceipt: {
                id: "rcp-print-1",
                receiptNumber: "RCP-PR-1",
                orderId: "order-pr-1",
                createdAt: "2026-12-21T10:00:00Z",
                snapshot: {
                  hotelName: "Grand Horizon Hotel & Restaurant",
                  currency: "INR",
                  receiptDetails: { address: "MG Road" },
                  orderNumber: "ORD-PR-1",
                  settledBy: "waiter@example.com",
                  orderType: "TAKEAWAY",
                  items: [
                    {
                      name: "Coffee",
                      price: 10,
                      quantity: 1,
                      discount: 0,
                      cgst: 0.25,
                      sgst: 0.25,
                      vat: 0,
                      lineTotal: 10.5,
                    },
                  ],
                  subtotal: 10,
                  discountTotal: 0,
                  taxTotal: 0.5,
                  grandTotal: 10.5,
                  paidAt: "2026-12-21T10:00:00Z",
                },
              },
            }}
          />
        </NotificationProvider>,
      );

      expect(screen.getByText("Cash Tendered")).toBeTruthy();
      expect(screen.getByText("Change Due")).toBeTruthy();
      expect(screen.getByText("Settled By")).toBeTruthy();
      expect(screen.getByText("waiter@example.com")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

      await waitFor(() => {
        expect(openSpy).toHaveBeenCalled();
        expect(fakeWin.document.write).toHaveBeenCalled();
      });

      expect(writtenHtml).toContain("urqr-test-receipt-style");
      expect(writtenHtml).toContain('href="http://localhost:3000/assets/billing-test.css"'.replace("http://localhost:3000", window.location.origin));
      expect(writtenHtml).toContain('class="receipt-wrap print-receipt"');
      expect(writtenHtml).toContain("visibility: visible !important");
      expect(writtenHtml).toContain("@page { size: 80mm auto; margin: 4mm; }");
      expect(writtenHtml).toContain("Grand Horizon Hotel &amp; Restaurant");
      expect(writtenHtml).toContain("BILL-PR-1");
      expect(writtenHtml).toContain("RCP-PR-1");
      expect(writtenHtml).toContain("Payment Status");
      expect(writtenHtml).toContain("Paid");
      expect(writtenHtml).toContain("waiter@example.com");
      expect(writtenHtml).toContain("CGST (2.5%)");
      expect(writtenHtml).toContain("SGST (2.5%)");
      expect(writtenHtml).not.toContain("Cash Tendered");
      expect(writtenHtml).not.toContain("Change Due");
      expect(writtenHtml).not.toContain("Chair / Table");
      expect(writtenHtml).toContain("urqr-receipt-paper");
    } finally {
      vi.unstubAllEnvs();
      styleEl.remove();
      linkEl.remove();
      openSpy.mockRestore();
    }
  });

  it("renders Dine In · Chair <chair> inside Order Type without a Chair / Table row across Receipt and LiveBillingReceipt", () => {
    const { rerender } = render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderType: "DINE_IN",
            chairCode: "C-12",
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Dine In · Chair C-12")).toBeTruthy();
    expect(screen.queryByText("Chair / Table")).toBeNull();

    rerender(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen
          onClose={vi.fn()}
          receipt={{
            ...receipt,
            orderType: "DINE_IN",
            chairCode: "GRHA1",
            backendReceipt: {
              id: "rcp-di-1",
              receiptNumber: "RCP-DI-1",
              orderId: "order-di-1",
              createdAt: "2026-12-22T11:00:00Z",
              snapshot: {
                hotelName: "Grand Horizon Hotel & Restaurant",
                currency: "INR",
                receiptDetails: { address: "MG Road" },
                orderNumber: "ORD-DI-1",
                orderType: "DINE_IN",
                chairCode: "GRHA1",
                items: [
                  {
                    name: "Filter Coffee",
                    price: 60,
                    quantity: 1,
                    discount: 0,
                    cgst: 1.5,
                    sgst: 1.5,
                    vat: 0,
                    lineTotal: 63,
                  },
                ],
                subtotal: 60,
                discountTotal: 0,
                taxTotal: 3,
                grandTotal: 63,
                paidAt: "2026-12-22T11:00:00Z",
              },
            },
          }}
        />
      </NotificationProvider>,
    );

    expect(screen.getByText("Dine In · Chair GRHA1")).toBeTruthy();
    expect(screen.queryByText("Chair / Table")).toBeNull();
  });

  it("embeds self-contained light receipt CSS and falls back to hidden iframe printing when popups are blocked", async () => {
    vi.stubEnv("MODE", "development");
    printReceiptMock.mockRejectedValue(new Error("Bridge offline"));
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const appendSpy = vi.spyOn(document.body, "appendChild");

    try {
      render(
        <NotificationProvider>
          <BillingReceiptModal
            isOpen
            onClose={vi.fn()}
            receipt={{
              ...receipt,
              backendReceipt: {
                id: "rcp-iframe-1",
                receiptNumber: "RCP-IF-1",
                orderId: "order-if-1",
                createdAt: "2026-12-21T10:00:00Z",
                snapshot: {
                  hotelName: "Grand Horizon Hotel & Restaurant",
                  currency: "INR",
                  receiptDetails: { address: "MG Road" },
                  orderNumber: "ORD-IF-1",
                  orderType: "TAKEAWAY",
                  items: [
                    {
                      name: "Coffee",
                      price: 10,
                      quantity: 1,
                      discount: 0,
                      cgst: 0.25,
                      sgst: 0.25,
                      vat: 0,
                      lineTotal: 10.5,
                    },
                  ],
                  subtotal: 10,
                  discountTotal: 0,
                  taxTotal: 0.5,
                  grandTotal: 10.5,
                  paidAt: "2026-12-21T10:00:00Z",
                },
              },
            }}
          />
        </NotificationProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

      await waitFor(() => {
        expect(openSpy).toHaveBeenCalled();
        const iframe = appendSpy.mock.calls.find(
          ([node]) => (node as HTMLElement)?.tagName === "IFRAME",
        )?.[0] as HTMLIFrameElement | undefined;
        expect(iframe).toBeTruthy();
      });
    } finally {
      appendSpy.mockRestore();
      openSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});

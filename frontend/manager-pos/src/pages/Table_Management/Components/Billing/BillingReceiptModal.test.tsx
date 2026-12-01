// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";
import { BillingReceiptModal } from "./BillingReceiptModal";

const { printReceiptMock } = vi.hoisted(() => ({
  printReceiptMock: vi.fn(),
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
    localStorage.setItem("tenant_id", "tenant-1");
    printReceiptMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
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
          orderId: receipt.orderId,
          tenantId: "tenant-1",
        }),
        expect.any(Number),
      );
    });
    expect(await screen.findByText("Receipt reprinted successfully.")).toBeTruthy();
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
      await screen.findByText("Receipt reprint failed: Printer offline"),
    ).toBeTruthy();
  });

  it("does not dispatch without an authenticated tenant", async () => {
    localStorage.removeItem("tenant_id");
    renderReceiptModal();

    fireEvent.click(screen.getByRole("button", { name: "Reprint receipt" }));

    expect(
      await screen.findByText(
        /without an authenticated tenant/,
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
          orderId: "ORD-LIVE-1",
          billNumber: "RCP-LIVE-1",
          tenantId: "tenant-1",
        }),
        expect.any(Number),
      );
    });
    expect(await screen.findByText("Receipt reprinted successfully.")).toBeTruthy();
  });
});

describe("BillingReceiptModal payment method display", () => {
  afterEach(() => {
    cleanup();
  });

  it("displays Payment: CASH with Cash Tendered and Change Due", () => {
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

    expect(screen.getByText("Payment: CASH")).toBeTruthy();
    expect(screen.getByText("Cash Tendered")).toBeTruthy();
    expect(screen.getByText("₹15.00")).toBeTruthy();
    expect(screen.getByText("Change Due")).toBeTruthy();
    expect(screen.getByText("₹4.50")).toBeTruthy();
  });

  it("displays Payment: UPI and hides Cash Tendered and Change Due", () => {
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

    expect(screen.getByText("Payment: UPI")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
  });

  it("displays Payment: CARD and hides Cash Tendered and Change Due", () => {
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

    expect(screen.getByText("Payment: CARD")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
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

    expect(screen.getByText("Payment: Unavailable")).toBeTruthy();
    expect(screen.queryByText("Cash Tendered")).toBeNull();
    expect(screen.queryByText("Change Due")).toBeNull();
  });
});

// @vitest-environment jsdom
import { useState } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { PosCheckoutModal } from "./PosCheckoutModal";
import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";
import { BillingReceiptModal } from "./BillingReceiptModal";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Day 8 Afternoon Tasks 2 & 3: PosCheckoutModal keyboard tab-order, focus trap, and receipt badges", () => {
  it("keeps initial focus without stealing it during Cash input, and skips disabled Confirm in Tab / Shift+Tab wrap", () => {
    render(
      <PosCheckoutModal
        isOpen={true}
        onClose={vi.fn()}
        subtotal={100}
        tax={5}
        total={105}
        initialMode="Cash"
        onConfirmPayment={vi.fn()}
      />
    );

    const closeBtn = screen.getByRole("button", { name: /Close modal/i });
    const confirmBtn = screen.getByRole("button", { name: /Confirm & Print Receipt/i }) as HTMLButtonElement;
    const cashInput = screen.getByRole("textbox", { name: /CASH RECEIVED/i }) as HTMLInputElement;
    const backspaceBtn = screen.getByRole("button", { name: /Backspace/i });

    expect(document.activeElement).toBe(closeBtn);
    expect(confirmBtn.disabled).toBe(true);

    // Focusing input and typing digits must NOT cause PopupModal effect to steal focus back to Close button
    cashInput.focus();
    fireEvent.change(cashInput, { target: { value: "5" } });
    expect(document.activeElement).toBe(cashInput);

    // Clear back to empty so Confirm stays disabled; Shift+Tab from first element wraps to last ENABLED control (Backspace)
    fireEvent.change(cashInput, { target: { value: "" } });
    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(backspaceBtn);

    // Tab from Backspace (last enabled control) wraps back to first element (Close modal)
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(closeBtn);
  });

  it("updates dynamic focus-trap targets cleanly when Confirm enables and across Cash / UPI / Card tabs", async () => {
    function CheckoutHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open Checkout
          </button>
          <PosCheckoutModal
            isOpen={open}
            onClose={() => setOpen(false)}
            subtotal={100}
            tax={5}
            total={105}
            initialMode="Cash"
            hotelUpiId="demo@upi"
            onConfirmPayment={vi.fn().mockResolvedValue(true)}
          />
        </>
      );
    }

    render(<CheckoutHarness />);

    const triggerBtn = screen.getByRole("button", { name: "Open Checkout" });
    triggerBtn.focus();
    fireEvent.click(triggerBtn);

    const closeBtn = screen.getByRole("button", { name: /Close modal/i });
    const upiTab = screen.getByRole("radio", { name: "UPI" });
    const cardTab = screen.getByRole("radio", { name: "Card" });

    // Enable Confirm on Cash tab via ₹200 quick preset -> Confirm becomes last focusable control
    fireEvent.click(screen.getByRole("button", { name: "₹200" }));
    const confirmBtn = screen.getByRole("button", { name: /Confirm & Print Receipt/i }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);

    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(closeBtn);

    // Switching to UPI updates focusable controls dynamically without crashing or holding stale Cash keypad nodes
    upiTab.focus();
    fireEvent.click(upiTab);
    expect(upiTab.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(upiTab);

    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    // Switching to Card maintains accessible focus order through confirmation into CheckoutStatus
    cardTab.focus();
    fireEvent.click(cardTab);
    expect(cardTab.getAttribute("aria-checked")).toBe("true");

    const cardConfirmBtn = screen.getByRole("button", { name: /Confirm & Print Receipt/i });
    closeBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cardConfirmBtn);

    fireEvent.click(cardConfirmBtn);
    const viewReceiptBtn = await screen.findByRole("button", { name: /View Receipt/i });

    // Inside CheckoutStatus view, focus trap wraps between Close modal and View Receipt
    const statusCloseBtn = screen.getByRole("button", { name: /Close modal/i });
    statusCloseBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(viewReceiptBtn);

    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(statusCloseBtn);

    // Dismissing restores focus cleanly back to the opening trigger control
    fireEvent.click(statusCloseBtn);
    await waitFor(() => {
      expect(document.activeElement).toBe(triggerBtn);
    });
  });

  it("renders BillingReceiptModal payment mode readout cleanly across Cash, UPI, and Card", () => {
    const { rerender } = render(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen={true}
          onClose={vi.fn()}
          receipt={{
            orderId: "ORD-101",
            date: "01 Dec 2026",
            time: "11:30 am",
            items: [{ name: "Filter Coffee", price: 60, quantity: 2 }],
            subtotal: 120,
            taxRate: 5,
            tax: 6,
            total: 126,
            paymentMethod: "Cash",
          }}
        />
      </NotificationProvider>
    );

    expect(screen.getByText("Payment Mode")).toBeDefined();
    expect(screen.getByText("CASH")).toBeDefined();

    rerender(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen={true}
          onClose={vi.fn()}
          receipt={{
            orderId: "ORD-102",
            date: "01 Dec 2026",
            time: "11:32 am",
            items: [{ name: "Masala Dosa", price: 110, quantity: 1 }],
            subtotal: 110,
            taxRate: 5,
            tax: 5.5,
            total: 115.5,
            paymentMethod: "UPI",
          }}
        />
      </NotificationProvider>
    );

    expect(screen.getByText("UPI")).toBeDefined();

    rerender(
      <NotificationProvider>
        <BillingReceiptModal
          isOpen={true}
          onClose={vi.fn()}
          receipt={{
            orderId: "ORD-103",
            date: "01 Dec 2026",
            time: "11:35 am",
            items: [{ name: "Paneer Tikka", price: 180, quantity: 1 }],
            subtotal: 180,
            taxRate: 5,
            tax: 9,
            total: 189,
            paymentMethod: "Card",
          }}
        />
      </NotificationProvider>
    );

    expect(screen.getByText("CARD")).toBeDefined();
    expect(screen.queryByLabelText("Payment summary")).toBeNull();
  });

  it("places Order ID in modal header right side, removes top Total Amount box, uses dynamic cash pills for 400rs, keeps single footer CTAs, and closes CheckoutStatus to billing on X click", async () => {
    const onClose = vi.fn();
    const onViewReceipt = vi.fn();
    const onConfirmPayment = vi.fn().mockResolvedValue(true);

    render(
      <PosCheckoutModal
        isOpen={true}
        onClose={onClose}
        orderId="4512"
        subtotal={380}
        tax={20}
        total={400}
        initialMode="Cash"
        onConfirmPayment={onConfirmPayment}
        onViewReceipt={onViewReceipt}
      />
    );

    expect(screen.queryByText("Total Amount")).toBeNull();
    expect(screen.queryByText("Amount Payable")).toBeNull();

    const modalHeader = document.querySelector(".pos-modal-header")!;
    expect(modalHeader.textContent).toContain("Order #4512");

    // Dynamic cash pills for 400 INR -> Exact Cash, ₹500, ₹1000, ₹2000
    expect(screen.getByRole("button", { name: "Exact Cash" })).toBeDefined();
    expect(screen.getByRole("button", { name: "₹500" })).toBeDefined();
    expect(screen.getByRole("button", { name: "₹1000" })).toBeDefined();
    expect(screen.getByRole("button", { name: "₹2000" })).toBeDefined();

    // Only one footer CTA across Cash, UPI, and Card
    fireEvent.click(screen.getByRole("radio", { name: "UPI" }));
    expect(screen.getAllByRole("button", { name: /Confirm/i }).length).toBe(1);
    expect(document.querySelector(".pos-modal-footer")!.textContent).toContain("Confirm Payment");

    fireEvent.click(screen.getByRole("radio", { name: "Card" }));
    expect(screen.getAllByRole("button", { name: /Confirm/i }).length).toBe(1);
    expect(document.querySelector(".pos-modal-footer")!.textContent).toContain("Confirm Payment");

    // Confirm Card -> View Receipt sits in fixed footer, and clicking X closes back to Billing instead of opening receipt
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Print Receipt/i }));
    const viewReceiptBtn = await screen.findByRole("button", { name: /View Receipt/i });
    expect(document.querySelector(".pos-modal-footer")!.contains(viewReceiptBtn)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Close modal/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onViewReceipt).not.toHaveBeenCalled();
  });
});

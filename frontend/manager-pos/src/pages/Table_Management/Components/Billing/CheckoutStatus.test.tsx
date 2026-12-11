// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { CheckoutStatus, type CheckoutPaymentMethod } from "./CheckoutStatus";
import { PosCheckoutModal } from "./PosCheckoutModal";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Day 8 Task 3 & Task 5: CheckoutStatus payment-method feedback & confirmation animation", () => {
  it("renders nothing when status is idle", () => {
    const { container } = render(
      <CheckoutStatus
        status="idle"
        paymentMethod="Cash"
        amountPaise={25000}
        onViewReceipt={vi.fn()}
        onBackToCheckout={vi.fn()}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it.each<[CheckoutPaymentMethod, string]>([
    ["Cash", "Cash Recorded"],
    ["UPI", "UPI Confirmed"],
    ["Card", "Card Confirmed"],
  ])(
    "displays %s confirmation headline and subtle confirmation animations on success without method icon badge",
    (paymentMethod, expectedHeadline) => {
      const onViewReceipt = vi.fn();

      const { container } = render(
        <CheckoutStatus
          status="success"
          paymentMethod={paymentMethod}
          amountPaise={18500}
          onViewReceipt={onViewReceipt}
          onBackToCheckout={vi.fn()}
        />
      );

      expect(screen.getByRole("heading", { name: expectedHeadline })).toBeDefined();
      expect(screen.queryByTestId("checkout-status-method-badge")).toBeNull();
      expect(screen.getByTestId("checkout-success-badge").className).toContain("animate-checkout-badge");
      expect(container.querySelector(".animate-checkout-confirm")).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /View Receipt/i }));
      expect(onViewReceipt).toHaveBeenCalledTimes(1);
    }
  );

  it("falls back cleanly without demo placeholder copy when paymentMethod is omitted", () => {
    render(
      <CheckoutStatus
        status="success"
        amountPaise={10000}
        onViewReceipt={vi.fn()}
        onBackToCheckout={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Payment Confirmed" })).toBeDefined();
    expect(screen.queryByText(/Demo Payment/i)).toBeNull();
    expect(screen.queryByTestId("checkout-status-method-badge")).toBeNull();
  });

  it.each<[CheckoutPaymentMethod, string, string]>([
    ["Cash", "Recording Cash Payment", "Recording Cash..."],
    ["UPI", "Confirming UPI Payment", "Confirming UPI..."],
    ["Card", "Authorizing Card Payment", "Authorizing Card..."],
  ])(
    "displays %s-specific confirmation copy during active online processing",
    (paymentMethod, expectedTitle, expectedButton) => {
      render(
        <CheckoutStatus
          status="processing"
          paymentMethod={paymentMethod}
          amountPaise={42000}
          onViewReceipt={vi.fn()}
          onBackToCheckout={vi.fn()}
        />
      );

      expect(screen.getByRole("heading", { name: expectedTitle })).toBeDefined();
      expect(screen.queryByTestId("checkout-status-method-badge")).toBeNull();
      const processingButton = screen.getByRole("button", { name: expectedButton });
      expect((processingButton as HTMLButtonElement).disabled).toBe(true);
    }
  );

  it("prioritizes connectivity warning over payment-method copy when browser is offline during processing", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);

    render(
      <CheckoutStatus
        status="processing"
        paymentMethod="UPI"
        amountPaise={30000}
        onViewReceipt={vi.fn()}
        onBackToCheckout={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Internet Connection Lost" })).toBeDefined();
  });

  it("preserves buffered offline sync and error fallback actions", () => {
    const onContinueBilling = vi.fn();
    const onBackToCheckout = vi.fn();

    const { rerender } = render(
      <CheckoutStatus
        status="buffered"
        paymentMethod="Cash"
        amountPaise={12000}
        onViewReceipt={vi.fn()}
        onBackToCheckout={onBackToCheckout}
        onContinueBilling={onContinueBilling}
      />
    );

    expect(screen.getByRole("heading", { name: "Order Saved Offline" })).toBeDefined();
    expect(screen.getByText("Pending Sync")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Continue Billing/i }));
    expect(onContinueBilling).toHaveBeenCalledTimes(1);

    rerender(
      <CheckoutStatus
        status="error"
        paymentMethod="Card"
        amountPaise={12000}
        error={{
          title: "Card Declined",
          message: "Insufficient balance on card.",
          requiresVerification: false,
        }}
        onViewReceipt={vi.fn()}
        onBackToCheckout={onBackToCheckout}
      />
    );

    expect(screen.getByRole("heading", { name: "Card Declined" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Back to Checkout/i }));
    expect(onBackToCheckout).toHaveBeenCalledTimes(1);
  });

  it.each<[CheckoutPaymentMethod, string]>([
    ["Cash", "Cash Recorded"],
    ["UPI", "UPI Confirmed"],
    ["Card", "Card Confirmed"],
  ])(
    "wires %s paymentMethod from PosCheckoutModal into CheckoutStatus upon confirmation",
    async (mode, expectedHeading) => {
      const onConfirmPayment = vi.fn().mockResolvedValue(true);

      render(
        <PosCheckoutModal
          isOpen={true}
          onClose={vi.fn()}
          subtotal={100}
          tax={5}
          total={105}
          initialMode={mode}
          hotelUpiId="demo@upi"
          onConfirmPayment={onConfirmPayment}
        />
      );

      if (mode === "Cash") {
        fireEvent.click(screen.getByRole("button", { name: "₹200" }));
      }

      const confirmBtn = screen.getByRole("button", { name: /Confirm & Print Receipt/i });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(screen.getByRole("heading", { name: expectedHeading })).toBeDefined();
      });
    }
  );

  it("switches payment tabs via 1/2/3 and ArrowLeft/ArrowRight without interfering with inputs", () => {
    render(
      <PosCheckoutModal
        isOpen={true}
        onClose={vi.fn()}
        subtotal={100}
        tax={5}
        total={105}
        initialMode="Cash"
        onConfirmPayment={vi.fn().mockResolvedValue(true)}
      />
    );

    const cashTab = screen.getByRole("radio", { name: "Cash" });
    const upiTab = screen.getByRole("radio", { name: "UPI" });
    const cardTab = screen.getByRole("radio", { name: "Card" });

    expect(cashTab.getAttribute("aria-checked")).toBe("true");

    // Typing "2" inside an input must not switch away from Cash
    const input = screen.getByRole("textbox");
    fireEvent.keyDown(input, { key: "2" });
    expect(cashTab.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "2" });
    expect(upiTab.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(cardTab.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(upiTab.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "1" });
    expect(cashTab.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "3" });
    expect(cardTab.getAttribute("aria-checked")).toBe("true");
  });
});

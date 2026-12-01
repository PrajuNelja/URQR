// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CardPaymentPanel } from "./CardPaymentPanel";

afterEach(() => {
  cleanup();
});

describe("CardPaymentPanel", () => {
  it("renders wireframe content and formatted payable amount", () => {
    render(
      <CardPaymentPanel
        payablePaise={45250}
        onConfirmPayment={vi.fn()}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Card Payment (EDC Terminal)" })
    ).toBeDefined();
    expect(
      screen.getByText("Swipe, tap, or insert customer card on the terminal.")
    ).toBeDefined();
    expect(screen.getByText("Amount is pre-set and synced.")).toBeDefined();
    expect(screen.getByText("₹452.50")).toBeDefined();
    expect(screen.getByRole("status").textContent).toContain("Terminal Ready");
    expect(
      screen.getByRole("button", { name: "Confirm Payment" })
    ).toBeDefined();
  });

  it("invokes onConfirmPayment callback when Confirm Payment is clicked", () => {
    const onConfirmPayment = vi.fn();

    render(
      <CardPaymentPanel
        payablePaise={10500}
        onConfirmPayment={onConfirmPayment}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirm Payment" }));
    expect(onConfirmPayment).toHaveBeenCalledTimes(1);
  });

  it("disables Confirm Payment CTA when disabled or submitting", () => {
    const onConfirmPayment = vi.fn();

    const { rerender } = render(
      <CardPaymentPanel
        payablePaise={10500}
        onConfirmPayment={onConfirmPayment}
        disabled
      />
    );

    const button = screen.getByRole("button", {
      name: "Confirm Payment",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onConfirmPayment).not.toHaveBeenCalled();

    rerender(
      <CardPaymentPanel
        payablePaise={10500}
        onConfirmPayment={onConfirmPayment}
        isSubmitting
      />
    );

    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("clamps negative or invalid payable amounts to ₹0.00", () => {
    render(
      <CardPaymentPanel
        payablePaise={-500}
        onConfirmPayment={vi.fn()}
      />
    );

    expect(screen.getByText("₹0.00")).toBeDefined();
  });
});

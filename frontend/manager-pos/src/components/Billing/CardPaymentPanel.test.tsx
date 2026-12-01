// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CardPaymentPanel } from "./CardPaymentPanel";

afterEach(() => {
  cleanup();
});

describe("CardPaymentPanel", () => {
  it("renders wireframe content and dynamically updates totalPaise", () => {
    const { rerender } = render(
      <CardPaymentPanel
        totalPaise={45250}
        isSubmitting={false}
        onConfirm={vi.fn()}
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

    rerender(
      <CardPaymentPanel
        totalPaise={128100}
        isSubmitting={false}
        onConfirm={vi.fn()}
      />
    );
    expect(screen.getByText("₹1,281.00")).toBeDefined();
  });

  it("invokes onConfirm callback when Confirm Payment is clicked", () => {
    const onConfirm = vi.fn();

    render(
      <CardPaymentPanel
        totalPaise={10500}
        isSubmitting={false}
        onConfirm={onConfirm}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirm Payment" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("disables CTA and prevents duplicate submissions while isSubmitting is true", () => {
    const onConfirm = vi.fn();

    render(
      <CardPaymentPanel
        totalPaise={10500}
        isSubmitting={true}
        onConfirm={onConfirm}
      />
    );

    const button = screen.getByRole("button", {
      name: "Confirm Payment",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("displays an error alert when error prop is provided", () => {
    render(
      <CardPaymentPanel
        totalPaise={10500}
        isSubmitting={false}
        onConfirm={vi.fn()}
        error="Card terminal timed out. Please retry."
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Card terminal timed out. Please retry."
    );
  });

  it("clamps negative or invalid totalPaise amounts to ₹0.00", () => {
    render(
      <CardPaymentPanel
        totalPaise={-500}
        isSubmitting={false}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByText("₹0.00")).toBeDefined();
  });
});

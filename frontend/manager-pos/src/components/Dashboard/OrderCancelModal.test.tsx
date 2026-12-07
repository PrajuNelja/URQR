// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderCancelModal } from "./OrderCancelModal";

const EXPECTED_CHIPS = [
  "Wrong order",
  "Guest Left",
  "Duplicate",
  "Test order",
] as const;

afterEach(() => {
  cleanup();
});

describe("Day 9 Task 3 & Day 10 Task 1: OrderCancelModal", () => {
  it("renders quick-select chips, optional notes, counter, and submits trimmed payload", () => {
    const onConfirm = vi.fn();

    render(
      <OrderCancelModal
        isOpen={true}
        onClose={vi.fn()}
        orderNumber="#ORD1283"
        onConfirm={onConfirm}
      />
    );

    expect(
      screen.getByRole("dialog", { name: /cancel order #ord1283/i })
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(
      /irreversible action/i
    );
    expect(screen.getByText("0 / 500")).toBeTruthy();

    for (const chipLabel of EXPECTED_CHIPS) {
      const chip = screen.getByRole("button", { name: chipLabel });
      expect(chip.getAttribute("aria-pressed")).toBe("false");
    }

    const confirmBtn = screen.getByRole("button", {
      name: /confirm cancel/i,
    }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    const wrongOrderChip = screen.getByRole("button", { name: "Wrong order" });
    fireEvent.click(wrongOrderChip);

    expect(wrongOrderChip.getAttribute("aria-pressed")).toBe("true");
    const reasonTextarea = screen.getByLabelText(
      /cancellation reason/i
    ) as HTMLTextAreaElement;
    expect(reasonTextarea.value).toBe("Wrong order");
    expect(screen.getByText("11 / 500")).toBeTruthy();

    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith({
      reason: "Wrong order",
      notes: "",
    });
  });

  it("rejects whitespace-only reasons, locks controls while submitting, and resets on close", () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <OrderCancelModal isOpen={true} onClose={onClose} isSubmitting={false} />
    );

    const reasonTextarea = screen.getByLabelText(
      /cancellation reason/i
    ) as HTMLTextAreaElement;
    const confirmBtn = screen.getByRole("button", {
      name: /confirm cancel/i,
    }) as HTMLButtonElement;

    fireEvent.change(reasonTextarea, { target: { value: "   " } });
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.change(reasonTextarea, { target: { value: "Test order" } });

    rerender(
      <OrderCancelModal isOpen={true} onClose={onClose} isSubmitting={true} />
    );

    expect(reasonTextarea.disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Guest Left" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: /keep order/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(confirmBtn.disabled).toBe(true);

    rerender(
      <OrderCancelModal isOpen={false} onClose={onClose} isSubmitting={false} />
    );
    rerender(
      <OrderCancelModal isOpen={true} onClose={onClose} isSubmitting={false} />
    );

    expect(
      (screen.getByLabelText(/cancellation reason/i) as HTMLTextAreaElement)
        .value
    ).toBe("");

    fireEvent.click(screen.getByRole("button", { name: /keep order/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("layers above DashboardOrderDrawer (z-[70]) and stops Escape from closing underlying drawer", () => {
    const onDrawerClose = vi.fn();
    const onModalClose = vi.fn();

    const handleDrawerEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDrawerClose();
    };
    window.addEventListener("keydown", handleDrawerEsc);

    try {
      render(
        <OrderCancelModal
          isOpen={true}
          onClose={onModalClose}
          orderNumber="NLJ-2026-0099"
        />,
      );

      const presentationBackdrop = screen.getByRole("presentation");
      expect(presentationBackdrop.className).toContain("z-[70]");

      fireEvent.keyDown(window, { key: "Escape", cancelable: true });
      expect(onModalClose).toHaveBeenCalledTimes(1);
      expect(onDrawerClose).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", handleDrawerEsc);
    }
  });

  it("supports Issue Refund vs No Refund for PAID/PARTIAL orders and skips refund for UNPAID orders", () => {
    const onConfirm = vi.fn();

    const { rerender } = render(
      <OrderCancelModal
        isOpen={true}
        onClose={vi.fn()}
        orderNumber="#ORD-PAID"
        paymentStatus="PAID"
        orderAmount={450}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByTestId("cancel-refund-section")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wrong order" }));
    fireEvent.click(screen.getByRole("button", { name: /No Refund/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm cancel/i }));
    expect(onConfirm).toHaveBeenLastCalledWith({
      reason: "Wrong order",
      notes: "",
      refundConfirmed: false,
    });

    rerender(
      <OrderCancelModal
        isOpen={false}
        onClose={vi.fn()}
        orderNumber="#ORD-PAID"
        paymentStatus="PARTIAL"
        orderAmount={200}
        onConfirm={onConfirm}
      />,
    );
    rerender(
      <OrderCancelModal
        isOpen={true}
        onClose={vi.fn()}
        orderNumber="#ORD-PARTIAL"
        paymentStatus="PARTIAL"
        orderAmount={200}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Guest Left" }));
    fireEvent.click(screen.getByRole("button", { name: /confirm cancel/i }));
    expect(onConfirm).toHaveBeenLastCalledWith({
      reason: "Guest Left",
      notes: "",
      refundConfirmed: true,
    });

    rerender(
      <OrderCancelModal
        isOpen={true}
        onClose={vi.fn()}
        orderNumber="#ORD-UNPAID"
        paymentStatus="UNPAID"
        orderAmount={150}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/no refund is needed/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /confirm cancel/i }));
    expect(onConfirm).toHaveBeenLastCalledWith({
      reason: "Guest Left",
      notes: "",
      refundConfirmed: false,
    });
  });
});

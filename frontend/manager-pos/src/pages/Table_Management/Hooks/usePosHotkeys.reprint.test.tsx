// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePosHotkeys } from "./usePosHotkeys";

function pressF9(options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key: "F9", cancelable: true, ...options });
  window.dispatchEvent(event);
  return event;
}
afterEach(cleanup);
describe("F9 receipt reprint shortcut", () => {
  it("dispatches reprint rather than Card selection or F12 print", () => {
    const reprint = vi.fn(), card = vi.fn(), print = vi.fn();
    renderHook(() => usePosHotkeys({onReprintLastReceipt: reprint, onSelectCard: card, onPrintReceipt: print}));
    expect(pressF9().defaultPrevented).toBe(true);
    expect(reprint).toHaveBeenCalledTimes(1);
    expect(card).not.toHaveBeenCalled();
    expect(print).not.toHaveBeenCalled();
  });
  it("ignores repeats and modified key presses", () => {
    const reprint = vi.fn();
    renderHook(() => usePosHotkeys({onReprintLastReceipt: reprint}));
    pressF9({repeat:true});
    pressF9({ctrlKey:true});
    expect(reprint).not.toHaveBeenCalled();
  });
  it("does not run while shortcuts are disabled", () => {
    const reprint = vi.fn();
    renderHook(() => usePosHotkeys({onReprintLastReceipt: reprint}, false));
    pressF9();
    expect(reprint).not.toHaveBeenCalled();
  });
  it("does not run over an open dialog", () => {
    const reprint = vi.fn();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    try {
      renderHook(() => usePosHotkeys({onReprintLastReceipt: reprint}));
      pressF9();
      expect(reprint).not.toHaveBeenCalled();
    } finally { dialog.remove(); }
  });

  it("dispatches F6 hold, F7 preview, F8 recall, Shift+F3 previous category, Alt+K keyboard, and Esc clear cart shortcuts", () => {
    const onHoldCart = vi.fn();
    const onPreviewOrder = vi.fn();
    const onRecallCart = vi.fn();
    const onPrevCategory = vi.fn();
    const onToggleKeyboard = vi.fn();
    const onClearCart = vi.fn();

    renderHook(() =>
      usePosHotkeys({
        onHoldCart,
        onPreviewOrder,
        onRecallCart,
        onPrevCategory,
        onToggleKeyboard,
        onClearCart,
      })
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F6", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F7", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F8", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F3", shiftKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", altKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));

    expect(onHoldCart).toHaveBeenCalledTimes(1);
    expect(onPreviewOrder).toHaveBeenCalledTimes(1);
    expect(onRecallCart).toHaveBeenCalledTimes(1);
    expect(onPrevCategory).toHaveBeenCalledTimes(1);
    expect(onToggleKeyboard).toHaveBeenCalledTimes(1);
    expect(onClearCart).toHaveBeenCalledTimes(1);
  });

  it("dispatches quantity stepper shortcuts (+, -, Delete, Alt+ArrowUp/Down, Alt+T) and ignores them inside text inputs", () => {
    const onIncrementQuantity = vi.fn();
    const onDecrementQuantity = vi.fn();
    const onRemoveActiveItem = vi.fn();
    const onSelectPrevCartItem = vi.fn();
    const onSelectNextCartItem = vi.fn();
    const onToggleTaxBreakdown = vi.fn();

    renderHook(() =>
      usePosHotkeys({
        onIncrementQuantity,
        onDecrementQuantity,
        onRemoveActiveItem,
        onSelectPrevCartItem,
        onSelectNextCartItem,
        onToggleTaxBreakdown,
      })
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "+", shiftKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "=", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "-", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", altKey: true, cancelable: true }));

    expect(onIncrementQuantity).toHaveBeenCalledTimes(2);
    expect(onDecrementQuantity).toHaveBeenCalledTimes(1);
    expect(onRemoveActiveItem).toHaveBeenCalledTimes(1);
    expect(onSelectPrevCartItem).toHaveBeenCalledTimes(1);
    expect(onSelectNextCartItem).toHaveBeenCalledTimes(1);
    expect(onToggleTaxBreakdown).toHaveBeenCalledTimes(1);

    const input = document.createElement("input");
    document.body.appendChild(input);
    try {
      input.focus();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
      expect(onIncrementQuantity).toHaveBeenCalledTimes(2);
      expect(onDecrementQuantity).toHaveBeenCalledTimes(1);
      expect(onRemoveActiveItem).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
    }
  });

  it("dispatches Q, Alt+Q, and digit shortcuts for direct multi-digit quantity entry while ignoring text inputs", () => {
    const onFocusQuantityInput = vi.fn();
    const onDirectQuantityDigit = vi.fn();

    renderHook(() =>
      usePosHotkeys({
        onFocusQuantityInput,
        onDirectQuantityDigit,
      })
    );

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "q", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "q", altKey: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "3", code: "Numpad3", cancelable: true }));

    expect(onFocusQuantityInput).toHaveBeenCalledTimes(2);
    expect(onDirectQuantityDigit).toHaveBeenNthCalledWith(1, "1");
    expect(onDirectQuantityDigit).toHaveBeenNthCalledWith(2, "3");

    const input = document.createElement("input");
    document.body.appendChild(input);
    try {
      input.focus();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "5", bubbles: true, cancelable: true }));
      expect(onFocusQuantityInput).toHaveBeenCalledTimes(2);
      expect(onDirectQuantityDigit).toHaveBeenCalledTimes(2);
    } finally {
      input.remove();
    }
  });
});

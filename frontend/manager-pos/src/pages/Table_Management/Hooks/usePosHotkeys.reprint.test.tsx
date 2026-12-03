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
});

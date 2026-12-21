import { useEffect } from "react";

export interface PosHotkeyActions {
  onHelp?: () => void;

  onSearchFocus?: () => void;

  onNextCategory?: () => void;

  onPrevCategory?: () => void;

  onQuickCashPay?: () => void;

  onClearCart?: () => void;

  onHoldCart?: () => void;

  onPreviewOrder?: () => void;

  onRecallCart?: () => void;

  onToggleKeyboard?: () => void;

  onToggleTaxBreakdown?: () => void;

  onIncrementQuantity?: () => void;

  onDecrementQuantity?: () => void;

  onFocusQuantityInput?: () => void;

  onDirectQuantityDigit?: (digit: string) => void;

  onRemoveActiveItem?: () => void;

  onSelectPrevCartItem?: () => void;

  onSelectNextCartItem?: () => void;

  onRefreshCatalog?: () => void;

  onNoteFocus?: () => void;

  onSelectCash?: () => void;

  onSelectUPI?: () => void;

  onSelectCard?: () => void;

  onCheckout?: () => void;

  onToggleFullscreen?: () => void;

  onPrintReceipt?: () => void;

  onReprintLastReceipt?: () => void;

  onEscape?: () => void;
}

// ==========================================
// CHECK WHETHER A MODAL IS OPEN
// ==========================================

function hasOpenDialog(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"]:not([data-state="closed"]),' +
      '[role="alertdialog"]:not([data-state="closed"]),' +
      "dialog[open]"
    )
  );
}

// ==========================================
// POS KEYBOARD SHORTCUT HOOK
// ==========================================

export function usePosHotkeys(
  actions: PosHotkeyActions,
  enabled = true
) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (
      event: KeyboardEvent
    ) => {
      // Ignore keyboard events already handled
      // by another component.
      if (event.defaultPrevented) {
        return;
      }

      const isInputTarget =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          Boolean(
            event.target.closest(
              "input, textarea, select, [contenteditable='true']"
            )
          ));

      const lowerKey = event.key.toLowerCase();
      const isAllowedAltShortcut =
        event.altKey &&
        (lowerKey === "k" ||
          lowerKey === "t" ||
          lowerKey === "q" ||
          event.key === "ArrowUp" ||
          event.key === "ArrowDown");
      const isAllowedShiftShortcut =
        event.shiftKey &&
        (event.key === "F3" || event.key === "+" || event.key === "=");

      // Ignore repeats and disallowed modifiers.
      if (
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        (event.altKey && !isAllowedAltShortcut) ||
        (event.shiftKey && !isAllowedShiftShortcut)
      ) {
        return;
      }

      // Existing modal components should handle
      // their own keyboard events.
      if (hasOpenDialog()) {
        return;
      }

      if (event.altKey) {
        if (lowerKey === "k" && actions.onToggleKeyboard) {
          event.preventDefault();
          actions.onToggleKeyboard();
        } else if (lowerKey === "t" && actions.onToggleTaxBreakdown) {
          event.preventDefault();
          actions.onToggleTaxBreakdown();
        } else if (lowerKey === "q" && actions.onFocusQuantityInput) {
          event.preventDefault();
          actions.onFocusQuantityInput();
        } else if (
          event.key === "ArrowUp" &&
          !isInputTarget &&
          actions.onSelectPrevCartItem
        ) {
          event.preventDefault();
          actions.onSelectPrevCartItem();
        } else if (
          event.key === "ArrowDown" &&
          !isInputTarget &&
          actions.onSelectNextCartItem
        ) {
          event.preventDefault();
          actions.onSelectNextCartItem();
        }
        return;
      }

      if (!isInputTarget) {
        if (
          (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") &&
          actions.onIncrementQuantity
        ) {
          event.preventDefault();
          actions.onIncrementQuantity();
          return;
        }
        if (
          (event.key === "-" ||
            event.key === "Subtract" ||
            event.code === "Minus" ||
            event.code === "NumpadSubtract") &&
          actions.onDecrementQuantity
        ) {
          event.preventDefault();
          actions.onDecrementQuantity();
          return;
        }
        if (lowerKey === "q" && actions.onFocusQuantityInput) {
          event.preventDefault();
          actions.onFocusQuantityInput();
          return;
        }
        const digitMatch = /^[0-9]$/.test(event.key)
          ? event.key
          : /^Numpad([0-9])$/.exec(event.code)?.[1] ?? null;
        if (digitMatch !== null && actions.onDirectQuantityDigit) {
          event.preventDefault();
          actions.onDirectQuantityDigit(digitMatch);
          return;
        }
        if (event.key === "Delete" && actions.onRemoveActiveItem) {
          event.preventDefault();
          actions.onRemoveActiveItem();
          return;
        }
      }

      const key = event.key;

      switch (key) {
        // ==================================
        // F1 - HELP
        // ==================================

        case "F1":
          if (actions.onHelp) {
            event.preventDefault();

            actions.onHelp();
          }

          break;

        // ==================================
        // F2 - FOCUS SEARCH
        // ==================================

        case "F2":
          if (actions.onSearchFocus) {
            event.preventDefault();

            actions.onSearchFocus();
          }

          break;

        // ==================================
        // F3 / SHIFT+F3 - CYCLE CATEGORY
        // ==================================

        case "F3":
          if (event.shiftKey && actions.onPrevCategory) {
            event.preventDefault();

            actions.onPrevCategory();
          } else if (!event.shiftKey && actions.onNextCategory) {
            event.preventDefault();

            actions.onNextCategory();
          }

          break;

        // ==================================
        // F4 - QUICK CASH PAY
        // ==================================

        case "F4":
          if (actions.onQuickCashPay) {
            event.preventDefault();

            actions.onQuickCashPay();
          }

          break;

        // ==================================
        // F5 - REFRESH CATALOG
        // ==================================

        case "F5":
          if (actions.onRefreshCatalog) {
            event.preventDefault();

            actions.onRefreshCatalog();
          }

          break;

        // ==================================
        // F6 - HOLD CART (OR FOCUS NOTE)
        // ==================================

        case "F6":
          if (actions.onHoldCart) {
            event.preventDefault();

            actions.onHoldCart();
          } else if (actions.onNoteFocus) {
            event.preventDefault();

            actions.onNoteFocus();
          }

          break;

        // ==================================
        // F7 - PREVIEW ORDER (OR SELECT CASH)
        // ==================================

        case "F7":
          if (actions.onPreviewOrder) {
            event.preventDefault();

            actions.onPreviewOrder();
          } else if (actions.onSelectCash) {
            event.preventDefault();

            actions.onSelectCash();
          }

          break;

        // ==================================
        // F8 - RECALL PARKED ORDER (OR SELECT UPI)
        // ==================================

        case "F8":
          if (actions.onRecallCart) {
            event.preventDefault();

            actions.onRecallCart();
          } else if (actions.onSelectUPI) {
            event.preventDefault();

            actions.onSelectUPI();
          }

          break;

        // ==================================
        // F9 - SELECT CARD
        // ==================================

        case "F9":
          if (actions.onReprintLastReceipt) {
            event.preventDefault();

            actions.onReprintLastReceipt();
          }

          break;

        // ==================================
        // F10 - OPEN CHECKOUT
        // ==================================

        case "F10":
          if (actions.onCheckout) {
            event.preventDefault();

            actions.onCheckout();
          }

          break;

        // ==================================
        // F11 - FULLSCREEN
        // ==================================

        case "F11":
          if (actions.onToggleFullscreen) {
            event.preventDefault();

            actions.onToggleFullscreen();
          }

          break;

        // ==================================
        // F12 - PRINT RECEIPT
        // ==================================

        case "F12":
          if (actions.onPrintReceipt) {
            event.preventDefault();

            actions.onPrintReceipt();
          }

          break;

        // ==================================
        // ESC - CLEAR ACTIVE CART
        // ==================================

        case "Escape":
          if (actions.onEscape) {
            event.preventDefault();

            actions.onEscape();
          } else if (actions.onClearCart) {
            event.preventDefault();

            actions.onClearCart();
          }

          break;

        default:
          break;
      }
    };

    // Register keyboard event listener in capture phase so browser F-key defaults are cleanly intercepted.
    window.addEventListener(
      "keydown",
      handleKeyDown,
      true
    );

    // Remove listener when component unmounts.
    return () => {
      window.removeEventListener(
        "keydown",
        handleKeyDown,
        true
      );
    };
  }, [actions, enabled]);
}
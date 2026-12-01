
import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { X } from "lucide-react";

import type { PopupModalProps } from "./PopupModal.types";

import {
  MODAL_BACKDROP,
  MODAL_PANEL_BASE,
  MODAL_SIZES,
  MODAL_HEADER,
  MODAL_TITLE,
  MODAL_CLOSE_BTN,
  MODAL_BODY,
  MODAL_FOOTER,
} from "./PopupModal.config";

import { Button } from "../Buttons/Button";

export const PopupModal = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  confirmText = "Confirm",
  cancelText = "Cancel",
  onConfirm,
  onCancel,
  isDanger = false,
  isLoading = false,
  size = "md",
  closeOnBackdrop = true,
  closeOnEscape = true,
  className = "",
  hideCloseButton = false,
}: PopupModalProps) => {
  const panelRef = useRef<HTMLDivElement>(null);

  // ==========================================
  // DAY 8 TASK 4
  // PREVENT KEYBOARD FOCUS RESET
  // ==========================================

  const onCloseRef = useRef(onClose);

  const closeOnEscapeRef = useRef(closeOnEscape);

  // Keep the latest close callback without
  // resetting the modal input focus.

  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;
  }, [onClose, closeOnEscape]);

  // ==========================================
  // MODAL FOCUS AND KEYBOARD MANAGEMENT
  // ==========================================

  useEffect(() => {
    if (!isOpen) return;

    const panel = panelRef.current;

    if (!panel) return;

    const getFocusableElements = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (element) =>
          element.tabIndex >= 0 &&
          !element.matches(":disabled") &&
          element.getClientRects().length > 0 &&
          !element.closest("[inert]") &&
          window.getComputedStyle(element)
            .visibility !== "hidden",
      );

    // Set initial focus only when the modal opens.
    // Do not reset focus after typing a digit.

    const focusableElements =
      getFocusableElements();

    if (focusableElements.length > 0) {
      focusableElements[0].focus();
    } else {
      panel.focus();
    }

    const handleKeyDown = (
      event: KeyboardEvent,
    ) => {
      // Do not intercept keyboard events belonging
      // to another active dialog.

      const activeDialog =
        document.activeElement?.closest(
          '[role="dialog"]',
        );

      if (activeDialog && activeDialog !== panel) {
        return;
      }

      if (event.defaultPrevented) return;

      // ======================================
      // ESCAPE KEY
      // ======================================

      if (
        event.key === "Escape" &&
        closeOnEscapeRef.current
      ) {
        onCloseRef.current();
        return;
      }

      // ======================================
      // ACCESSIBLE TAB FOCUS TRAP
      // ======================================

      if (event.key === "Tab") {
        // Refresh the list because payment tabs
        // may contain different input elements.

        const elements = getFocusableElements();

        if (elements.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }

        const firstElement = elements[0];

        const lastElement =
          elements[elements.length - 1];

        const activeElement =
          document.activeElement;

        if (
          !panel.contains(activeElement) ||
          activeElement === panel
        ) {
          event.preventDefault();

          if (event.shiftKey) {
            lastElement.focus();
          } else {
            firstElement.focus();
          }

          return;
        }

        if (
          event.shiftKey &&
          activeElement === firstElement
        ) {
          event.preventDefault();
          lastElement.focus();
        } else if (
          !event.shiftKey &&
          activeElement === lastElement
        ) {
          event.preventDefault();
          firstElement.focus();
        }
      }

      // Numeric input, Backspace and decimal keys
      // retain their normal browser behaviour.
    };

    window.addEventListener(
      "keydown",
      handleKeyDown,
    );

    return () => {
      window.removeEventListener(
        "keydown",
        handleKeyDown,
      );
    };

    // Focus management runs only when opening
    // or closing the modal.

  }, [isOpen]);

  // ==========================================
  // BACKGROUND SCROLL PROTECTION
  // ==========================================

  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow =
      document.body.style.overflow;

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow =
        originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  // ==========================================
  // BACKDROP CLOSE
  // ==========================================

  const handleBackdrop = (
    event: MouseEvent<HTMLDivElement>,
  ) => {
    if (
      event.target === event.currentTarget &&
      closeOnBackdrop
    ) {
      onClose();
    }
  };

  // ==========================================
  // CANCEL HANDLER
  // ==========================================

  const handleCancel = () => {
    if (onCancel) {
      onCancel();
    } else {
      onClose();
    }
  };

  const showFooter =
    footer !== undefined ||
    onConfirm !== undefined;

  // ==========================================
  // MODAL UI
  // EXISTING DESIGN PRESERVED
  // ==========================================

  const modalContent = (
    <div
      className={MODAL_BACKDROP}
      onClick={handleBackdrop}
      role="presentation"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`
          relative
          ${MODAL_PANEL_BASE}
          ${MODAL_SIZES[size]}
          ${className}
        `.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={
          title ? "modal-title" : undefined
        }
        aria-label={
          title ? undefined : "Dialog"
        }
      >
        {/* EXISTING HEADER */}

        {title ? (
          <div className={MODAL_HEADER}>
            <h2
              id="modal-title"
              className={MODAL_TITLE}
            >
              {title}
            </h2>

            {!hideCloseButton && (
              <button
                type="button"
                className={MODAL_CLOSE_BTN}
                onClick={onClose}
                aria-label="Close modal"
                title="Close"
              >
                <X
                  size={18}
                  strokeWidth={2.5}
                />
              </button>
            )}
          </div>
        ) : (
          !hideCloseButton && (
            <button
              type="button"
              className={`
                ${MODAL_CLOSE_BTN}
                absolute right-4 top-4 z-10
              `}
              onClick={onClose}
              aria-label="Close modal"
              title="Close"
            >
              <X
                size={18}
                strokeWidth={2.5}
              />
            </button>
          )
        )}

        {/* EXISTING MODAL BODY */}

        <div
          className={`
            ${MODAL_BODY}
            ${!title ? "pt-12" : ""}
          `}
        >
          {children}
        </div>

        {/* EXISTING MODAL FOOTER */}

        {showFooter && (
          <div className={MODAL_FOOTER}>
            {footer ?? (
              <>
                <Button
                  variant="outline"
                  onClick={handleCancel}
                  disabled={isLoading}
                >
                  {cancelText}
                </Button>

                {onConfirm && (
                  <Button
                    variant={
                      isDanger
                        ? "danger"
                        : "primary"
                    }
                    onClick={onConfirm}
                    isLoading={isLoading}
                  >
                    {confirmText}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(
    modalContent,
    document.body,
  );
};

export default PopupModal;

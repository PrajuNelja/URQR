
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

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      !element.closest('[aria-hidden="true"], [hidden], [inert]') &&
      element.style.display !== "none" &&
      element.style.visibility !== "hidden"
  );
}

export const PopupModal = ({
  isOpen,
  onClose,
  title,
  headerMeta,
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
  backdropClassName = "",
  hideCloseButton = false,
}: PopupModalProps) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);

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

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const initialFocusable = getFocusableElements(panel);
    if (initialFocusable.length > 0) {
      initialFocusable[0].focus();
    } else {
      panel.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const activeDialog = document.activeElement?.closest('[role="dialog"]');
      if (activeDialog && activeDialog !== panel) {
        return;
      }

      if (event.defaultPrevented) return;

      if (event.key === "Escape") {
        if (!closeOnEscapeRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab") {
        const focusableElements = getFocusableElements(panel);
        if (focusableElements.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        const activeElement =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;

        if (!activeElement || !panel.contains(activeElement)) {
          event.preventDefault();
          (event.shiftKey ? lastElement : firstElement).focus();
          return;
        }

        if (event.shiftKey && (activeElement === firstElement || activeElement === panel)) {
          event.preventDefault();
          lastElement.focus();
        } else if (!event.shiftKey && activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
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
      className={`${MODAL_BACKDROP} ${backdropClassName}`.trim()}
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

            <div className="flex items-center gap-2.5 shrink-0">
              {headerMeta}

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

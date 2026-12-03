import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "../Buttons/Button";
import { IconButton } from "../Buttons/IconButton";
import { PosIcon } from "../Icons/PosIcon";
import { Alert } from "../Notification/Alert";

export interface ItemDeleteModalProps {
  isOpen: boolean;
  item: { id: string | number; name: string } | null;
  isDeleting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (itemId: string) => Promise<void> | void;
}

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]):not(:disabled)';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      !element.closest('[aria-hidden="true"], [hidden], [inert]'),
  );
}

function extractDeleteErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const maybeAxios = error as {
      response?: { data?: { message?: unknown } };
      message?: unknown;
    };

    const backendMessage = maybeAxios.response?.data?.message;
    if (typeof backendMessage === "string" && backendMessage.trim()) {
      return backendMessage;
    }

    if (typeof maybeAxios.message === "string" && maybeAxios.message.trim()) {
      return maybeAxios.message;
    }
  }

  return "Unable to delete menu item. Please try again.";
}

interface ItemDeleteModalBodyProps {
  item: { id: string; name: string };
  externalDeleting: boolean;
  externalError: string | null;
  onClose: () => void;
  onConfirm: (itemId: string) => Promise<void> | void;
}

function ItemDeleteModalBody({
  item,
  externalDeleting,
  externalError,
  onClose,
  onConfirm,
}: ItemDeleteModalBodyProps) {
  const [localDeleting, setLocalDeleting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(false);

  const busy = externalDeleting || localDeleting;
  const displayError = localError ?? externalError;

  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  }, [busy, onClose]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    cancelBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;

      if (event.key === "Escape") {
        if (!busyRef.current) {
          onCloseRef.current();
        }
        return;
      }

      if (event.key === "Tab") {
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;

        if (!active || !panel.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && (active === first || active === panel)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  const handleConfirm = async () => {
    if (busy) return;
    setLocalError(null);
    setLocalDeleting(true);
    try {
      await onConfirm(item.id);
    } catch (error: unknown) {
      setLocalError(extractDeleteErrorMessage(error));
    } finally {
      setLocalDeleting(false);
    }
  };

  return createPortal(
    <div
      id="delete-item-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3B2A1E]/40 p-[16px]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-item-title"
        aria-describedby="delete-item-message"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-surface text-text shadow-xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-solid border-border px-6 py-[16px]">
          <div className="flex items-center gap-2">
            <AlertTriangle
              size={20}
              className="shrink-0 text-error"
              aria-hidden="true"
            />
            <h2
              id="delete-item-title"
              className="m-0 font-title-md text-[18px] leading-[24px] font-semibold text-text"
            >
              Delete Menu Item
            </h2>
          </div>
          <IconButton
            id="close-delete-item-btn"
            variant="ghost"
            size="sm"
            label="Close confirmation"
            disabled={busy}
            onClick={onClose}
            icon={<PosIcon name="close" size={18} aria-hidden="true" />}
            className="!h-[32px] !w-[32px] shrink-0 cursor-pointer rounded-lg !text-text-secondary hover:!bg-surface-alt hover:!text-text dark:hover:!bg-[#2E241C] dark:hover:!text-[#F5EEE0]"
          />
        </div>

        <div className="space-y-[16px] px-6 py-[20px]">
          <p
            id="delete-item-message"
            className="m-0 font-body-md text-[14px] leading-[20px] text-text-secondary"
          >
            {`Are you sure you want to delete "${item.name}"? This action cannot be undone.`}
          </p>

          {displayError ? (
            <Alert type="error" title="Cannot delete item" className="p-3">
              {displayError}
            </Alert>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-solid border-border bg-surface-alt/50 px-6 py-[16px]">
          <Button
            ref={cancelBtnRef}
            id="cancel-delete-item-btn"
            variant="outline"
            onClick={onClose}
            disabled={busy}
            className="font-label-lg rounded-xl border border-border bg-surface px-[16px] py-2 text-sm font-semibold text-text shadow-none hover:bg-surface-alt"
          >
            Cancel
          </Button>
          <Button
            id="confirm-delete-item-btn"
            variant="danger"
            onClick={() => {
              void handleConfirm();
            }}
            isLoading={busy}
            className="font-label-lg rounded-xl bg-error px-[18px] py-2 text-sm font-semibold text-on-primary shadow-none hover:bg-[#7F1D1D]"
          >
            Delete Item
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation modal shown before soft-deleting a menu item.
 */
export function ItemDeleteModal({
  isOpen,
  item,
  isDeleting = false,
  error = null,
  onClose,
  onConfirm,
}: ItemDeleteModalProps) {
  if (!isOpen || !item) return null;

  return (
    <ItemDeleteModalBody
      key={String(item.id)}
      item={{ id: String(item.id), name: item.name }}
      externalDeleting={isDeleting}
      externalError={error}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

export default ItemDeleteModal;

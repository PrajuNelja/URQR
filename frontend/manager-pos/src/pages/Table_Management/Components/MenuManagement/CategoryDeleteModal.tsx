import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../../../../components/Buttons/Button";
import { IconButton } from "../../../../components/Buttons/IconButton";
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { Alert } from "../../../../components/Notification/Alert";

export interface CategoryDeleteModalProps {
  isOpen: boolean;
  category: { id: string; name: string } | null;
  itemCount?: number;
  entityType?: "category" | "item";
  isDeleting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (categoryId: string) => Promise<void> | void;
}

const DEFAULT_CONFLICT_MESSAGE =
  "Cannot deactivate a category while active menu items reference it";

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
      response?: { status?: number; data?: { message?: unknown } };
      status?: number;
      message?: unknown;
    };

    const backendMessage = maybeAxios.response?.data?.message;
    if (typeof backendMessage === "string" && backendMessage.trim()) {
      return backendMessage;
    }

    const status = maybeAxios.response?.status ?? maybeAxios.status;
    if (status === 409) {
      return DEFAULT_CONFLICT_MESSAGE;
    }

    if (typeof maybeAxios.message === "string" && maybeAxios.message.trim()) {
      if (maybeAxios.message.includes("409")) {
        return DEFAULT_CONFLICT_MESSAGE;
      }
      return maybeAxios.message;
    }
  }

  return "Unable to delete category. Please try again.";
}

interface CategoryDeleteModalBodyProps {
  category: { id: string; name: string };
  itemCount: number;
  entityType: "category" | "item";
  externalDeleting: boolean;
  externalError: string | null;
  onClose: () => void;
  onConfirm: (categoryId: string) => Promise<void> | void;
}

function CategoryDeleteModalBody({
  category,
  itemCount,
  entityType,
  externalDeleting,
  externalError,
  onClose,
  onConfirm,
}: CategoryDeleteModalBodyProps) {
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

  const isItem = entityType === "item";
  const confirmationCopy = isItem
    ? `Are you sure you want to delete "${category.name}"? This action cannot be undone.`
    : itemCount > 0
      ? `Are you sure you want to delete "${category.name}"? This category currently has ${itemCount} ${itemCount === 1 ? "item" : "items"}.`
      : `Are you sure you want to delete "${category.name}"? This action will remove the category from your menu filters.`;

  const modalTitle = isItem ? "Delete Menu Item" : "Delete Category";
  const confirmLabel = isItem ? "Delete Item" : "Delete Category";
  const alertTitle = isItem ? "Cannot delete item" : "Cannot delete category";

  const handleConfirm = async () => {
    if (busy) return;
    setLocalError(null);
    setLocalDeleting(true);
    try {
      await onConfirm(category.id);
    } catch (error: unknown) {
      setLocalError(extractDeleteErrorMessage(error));
    } finally {
      setLocalDeleting(false);
    }
  };

  return createPortal(
    <div
      id="delete-category-modal"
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
        aria-labelledby="delete-category-title"
        aria-describedby="delete-category-message"
        className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-border bg-surface text-text shadow-xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-solid border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <AlertTriangle
              size={20}
              className="shrink-0 text-error"
              aria-hidden="true"
            />
            <h2
              id={isItem ? "delete-item-title" : "delete-category-title"}
              className="m-0 font-title-md text-[18px] leading-[24px] font-semibold text-text"
            >
              {modalTitle}
            </h2>
          </div>
          <IconButton
            id="close-delete-category-btn"
            variant="ghost"
            size="sm"
            label="Close confirmation"
            disabled={busy}
            onClick={onClose}
            icon={<PosIcon name="close" size={18} aria-hidden="true" />}
            className="!h-[32px] !w-[32px] shrink-0 cursor-pointer rounded-lg !text-text-secondary hover:!bg-surface-alt hover:!text-text dark:hover:!bg-[#2E241C] dark:hover:!text-[#F5EEE0]"
          />
        </div>

        <div className="flex flex-col gap-4 px-6 py-5">
          <p
            id="delete-category-message"
            className="m-0 font-body-md text-[14px] leading-[22px] text-text-secondary"
          >
            {confirmationCopy}
          </p>

          {displayError && (
            <Alert type="error" title={alertTitle} className="!p-3.5 !rounded-xl">
              {displayError}
            </Alert>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-solid border-border bg-surface-alt/50 px-6 py-4">
          <Button
            ref={cancelBtnRef}
            id="cancel-delete-category-btn"
            variant="outline"
            onClick={onClose}
            disabled={busy}
            className="font-label-lg rounded-xl border border-border bg-surface px-[16px] py-2 text-sm font-semibold text-text shadow-none hover:bg-surface-alt"
          >
            Cancel
          </Button>
          <Button
            id={isItem ? "confirm-delete-item-btn" : "confirm-delete-category-btn"}
            variant="danger"
            onClick={() => {
              void handleConfirm();
            }}
            isLoading={busy}
            className="font-label-lg rounded-xl bg-error px-[18px] py-2 text-sm font-semibold text-on-primary shadow-none hover:bg-[#7F1D1D]"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function CategoryDeleteModal({
  isOpen,
  category,
  itemCount = 0,
  entityType = "category",
  isDeleting = false,
  error = null,
  onClose,
  onConfirm,
}: CategoryDeleteModalProps) {
  if (!isOpen || !category) return null;

  return (
    <CategoryDeleteModalBody
      key={`${entityType}:${category.id}`}
      category={category}
      itemCount={itemCount}
      entityType={entityType}
      externalDeleting={isDeleting}
      externalError={error}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

export default CategoryDeleteModal;

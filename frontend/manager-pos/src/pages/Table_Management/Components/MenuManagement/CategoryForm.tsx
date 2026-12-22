import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../../../components/Buttons/Button";
import { IconButton } from "../../../../components/Buttons/IconButton";
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { InputField } from "../../../../components/InputField/InputField";

export interface CategoryFormValues {
  name: string;
}

export interface CategoryFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (values: CategoryFormValues) => Promise<void> | void;
  initialCategory?: { id: string; name: string } | null;
  existingCategoryNames?: string[];
  isSubmitting?: boolean;
  submitError?: string | null;
}

const categoryFormSchema = z.object({
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(1, "Please enter a category name.")
        .max(120, "Category name must be 120 characters or fewer."),
    ),
});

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

function extractCategoryErrorMessage(error: unknown): string {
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
      return "A category with this name already exists.";
    }

    if (typeof maybeAxios.message === "string" && maybeAxios.message.trim()) {
      return maybeAxios.message;
    }
  }

  return "Unable to save category. Please try again.";
}

interface CategoryFormBodyProps {
  initialName: string;
  isEdit: boolean;
  existingCategoryNames: string[];
  externalSubmitting: boolean;
  externalError: string | null;
  onClose: () => void;
  onSubmit: (values: CategoryFormValues) => Promise<void> | void;
}

function CategoryFormBody({
  initialName,
  isEdit,
  existingCategoryNames,
  externalSubmitting,
  externalError,
  onClose,
  onSubmit,
}: CategoryFormBodyProps) {
  const [name, setName] = useState(initialName);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSubmitting, setLocalSubmitting] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(false);

  const busy = externalSubmitting || localSubmitting;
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

    inputRef.current?.focus();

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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    const parsed = categoryFormSchema.safeParse({ name });
    if (!parsed.success) {
      const issueMessage =
        parsed.error.issues[0]?.message ?? "Please enter a category name.";
      setLocalError(issueMessage);
      inputRef.current?.focus();
      return;
    }

    const trimmedName = parsed.data.name;
    const originalLower = initialName.trim().toLowerCase();
    const isDuplicate = existingCategoryNames.some((existing) => {
      const candidate = existing.trim().toLowerCase();
      if (!candidate) return false;
      if (isEdit && candidate === originalLower) return false;
      return candidate === trimmedName.toLowerCase();
    });

    if (isDuplicate) {
      setLocalError(`"${trimmedName}" already exists.`);
      inputRef.current?.focus();
      return;
    }

    setLocalError(null);
    setLocalSubmitting(true);
    try {
      await onSubmit({ name: trimmedName });
    } catch (error: unknown) {
      setLocalError(extractCategoryErrorMessage(error));
      inputRef.current?.focus();
    } finally {
      setLocalSubmitting(false);
    }
  };

  return createPortal(
    <div
      id="category-modal"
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
        aria-labelledby="category-modal-title"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-surface text-text shadow-xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-solid border-border px-6 py-[16px]">
          <h2
            id="category-modal-title"
            className="m-0 font-title-md text-[18px] leading-[24px] font-semibold text-text"
          >
            {isEdit ? "Edit Category" : "Add Category"}
          </h2>
          <IconButton
            id="close-category-modal-btn"
            variant="ghost"
            size="sm"
            label="Close category modal"
            disabled={busy}
            onClick={onClose}
            icon={<PosIcon name="close" size={18} aria-hidden="true" />}
            className="!h-[32px] !w-[32px] shrink-0 cursor-pointer rounded-lg !text-text-secondary hover:!bg-surface-alt hover:!text-text dark:hover:!bg-[#2E241C] dark:hover:!text-[#F5EEE0]"
          />
        </div>

        <form
          id="category-form"
          noValidate
          autoComplete="off"
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
        >
          <div className="px-6 py-[20px]">
            <InputField
              ref={inputRef}
              id="input-new-category"
              name="name"
              type="text"
              label="Category Name"
              required
              maxLength={120}
              fieldSize="sm"
              value={name}
              disabled={busy}
              placeholder="e.g. Beverages"
              error={displayError ?? undefined}
              onChange={(event) => {
                setName(event.target.value);
                if (localError) {
                  setLocalError(null);
                }
              }}
              className="font-body-md rounded-xl"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-solid border-border bg-surface-alt/50 px-6 py-[16px]">
            <Button
              id="cancel-category-modal-btn"
              variant="outline"
              onClick={onClose}
              disabled={busy}
              className="font-label-lg rounded-xl border border-border bg-surface px-[16px] py-2 text-sm font-semibold text-text shadow-none hover:bg-surface-alt"
            >
              Cancel
            </Button>
            <Button
              id="save-category-btn"
              type="submit"
              variant="primary"
              isLoading={busy}
              className="font-label-lg rounded-xl bg-primary px-[18px] py-2 text-sm font-semibold text-on-primary shadow-none hover:bg-primary-dark"
            >
              Save Category
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export function CategoryForm({
  isOpen,
  onClose,
  onSubmit,
  initialCategory = null,
  existingCategoryNames = [],
  isSubmitting = false,
  submitError = null,
}: CategoryFormProps) {
  if (!isOpen) return null;

  const isEdit = Boolean(initialCategory?.id);
  const formKey = `${initialCategory?.id ?? "new"}:${initialCategory?.name ?? ""}`;

  return (
    <CategoryFormBody
      key={formKey}
      initialName={initialCategory?.name ?? ""}
      isEdit={isEdit}
      existingCategoryNames={existingCategoryNames}
      externalSubmitting={isSubmitting}
      externalError={submitError}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
}

export default CategoryForm;

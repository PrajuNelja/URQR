import { useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { useModalFocusTrap } from "../lib/useModalFocusTrap";

export interface ConfirmActionRequest {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: "danger" | "success" | "primary";
  onConfirm: () => void;
}

export interface ConfirmActionModalProps {
  request: ConfirmActionRequest | null;
  onClose: () => void;
  testId?: string;
  confirmTestId?: string;
  cancelTestId?: string;
}

export function ConfirmActionModal({
  request,
  onClose,
  testId = "confirm-action-modal",
  confirmTestId = "confirm-action-btn",
  cancelTestId = "cancel-action-btn",
}: ConfirmActionModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(Boolean(request), modalRef, onClose);

  if (!request) return null;

  const variant = request.variant ?? "danger";
  const badgeClasses =
    variant === "danger"
      ? "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]"
      : variant === "success"
        ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-success)]"
        : "bg-[var(--urqr-surface-alt)] text-[var(--urqr-primary)]";
  const confirmBtnClasses =
    variant === "danger"
      ? "bg-[var(--urqr-error)]"
      : variant === "success"
        ? "bg-[var(--urqr-success)]"
        : "bg-[var(--urqr-primary)]";

  return (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      data-testid={testId}
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--urqr-surface)] border border-[var(--urqr-border)] shadow-xl p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-lg shrink-0 ${badgeClasses}`}>
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--urqr-text)]">
              {request.title}
            </h2>
            <p className="mt-1 text-xs text-[var(--urqr-text-secondary)]">
              {request.description}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid={cancelTestId}
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[var(--urqr-border)] bg-white text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid={confirmTestId}
            onClick={() => {
              request.onConfirm();
              onClose();
            }}
            className={`h-9 px-4 rounded-lg text-white text-xs font-bold cursor-pointer ${confirmBtnClasses}`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

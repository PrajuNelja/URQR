import { useState } from "react";
import { AlertTriangle, XCircle } from "lucide-react";
import { Button } from "../Buttons/Button";
import { PopupModal } from "../PopupModal/PopupModal";

const QUICK_CANCEL_REASONS = [
  "Wrong Order",
  "Guest Left",
  "Duplicate Order",
  "Test Order",
] as const;

const MAX_REASON_LENGTH = 500;

export interface OrderCancelPayload {
  reason: string;
  notes: string;
}

export interface OrderCancelModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderNumber?: string | null;
  isSubmitting?: boolean;
  onConfirm?: (payload: OrderCancelPayload) => void;
}

/**
 * Cancellation confirmation modal for Dashboard orders
 * (Day 9 Afternoon Task 3 & Day 10 Morning Task 1),
 * aligned to the Order Management URQR specification.
 */
export function OrderCancelModal({
  isOpen,
  onClose,
  orderNumber,
  isSubmitting = false,
  onConfirm,
}: OrderCancelModalProps) {
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setReason("");
      setNotes("");
    }
  }

  const trimmedReason = reason.trim();
  const canConfirm =
    trimmedReason.length >= 1 &&
    trimmedReason.length <= MAX_REASON_LENGTH &&
    !isSubmitting;

  const handleConfirm = () => {
    if (!canConfirm) return;
    onConfirm?.({
      reason: trimmedReason,
      notes: notes.trim(),
    });
  };

  const title = orderNumber ? `Cancel Order ${orderNumber}` : "Cancel Order";

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="md"
      backdropClassName="z-[70]"
      closeOnBackdrop={!isSubmitting}
      closeOnEscape={!isSubmitting}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Keep Order
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleConfirm}
            disabled={!canConfirm}
            isLoading={isSubmitting}
            leftIcon={<XCircle size={16} aria-hidden="true" />}
          >
            Confirm Cancel
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-error/25 bg-[#FFDAD6]/45 px-3 py-2.5 text-[13px] text-error dark:border-error/40 dark:bg-[#3B1818] dark:text-[#FCA5A5]"
        >
          <AlertTriangle
            size={16}
            className="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <span>
            Irreversible action — updates sales totals &amp; audit log.
          </span>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-text-secondary">
            Quick-Select Reason
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CANCEL_REASONS.map((chip) => {
              const isSelected = trimmedReason === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  disabled={isSubmitting}
                  aria-pressed={isSelected}
                  onClick={() => setReason(chip)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors duration-120 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 ${
                    isSelected
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface-alt text-text hover:bg-surface-alt/80"
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="cancel-reason-input"
              className="text-xs font-semibold text-text"
            >
              Cancellation Reason <span className="text-error">*</span>
            </label>
            <span className="font-mono text-[13px] font-medium tabular-nums text-text-secondary">
              {reason.length} / {MAX_REASON_LENGTH}
            </span>
          </div>
          <textarea
            id="cancel-reason-input"
            rows={3}
            maxLength={MAX_REASON_LENGTH}
            required
            value={reason}
            disabled={isSubmitting}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Enter reason for cancelling this order (1–500 characters)..."
            className="w-full resize-none rounded-md border border-border bg-surface-alt p-2.5 text-sm text-text placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-error disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#251D17] dark:text-[#F5EEE0]"
          />
        </div>

        <div>
          <label
            htmlFor="cancel-notes-input"
            className="mb-1.5 block text-xs font-semibold text-text"
          >
            Notes{" "}
            <span className="font-normal text-text-secondary">(Optional)</span>
          </label>
          <textarea
            id="cancel-notes-input"
            rows={2}
            value={notes}
            disabled={isSubmitting}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Add optional context for the audit log..."
            className="w-full resize-none rounded-md border border-border bg-surface-alt p-2.5 text-sm text-text placeholder:text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#251D17] dark:text-[#F5EEE0]"
          />
        </div>
      </div>
    </PopupModal>
  );
}

export default OrderCancelModal;

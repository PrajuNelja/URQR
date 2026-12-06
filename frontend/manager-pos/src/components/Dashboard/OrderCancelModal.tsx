import { useState } from "react";
import { AlertTriangle, XCircle } from "lucide-react";
import { Button } from "../Buttons/Button";
import { PopupModal } from "../PopupModal/PopupModal";
import {
  formatInr,
  type BackendPaymentStatus,
} from "../../pages/Table_Management/Types/Orders";

const QUICK_CANCEL_REASONS = [
  "Wrong order",
  "Guest Left",
  "Duplicate",
  "Test order",
] as const;

const MAX_REASON_LENGTH = 500;

export interface OrderCancelPayload {
  reason: string;
  notes: string;
  refundConfirmed?: boolean;
}

export interface OrderCancelModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderNumber?: string | null;
  paymentStatus?: BackendPaymentStatus;
  orderAmount?: number | null;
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
  paymentStatus,
  orderAmount,
  isSubmitting = false,
  onConfirm,
}: OrderCancelModalProps) {
  const defaultRefundChoice =
    paymentStatus === "PAID" || paymentStatus === "PARTIAL";
  const [reason, setReason] = useState("");
  const [refundChoice, setRefundChoice] = useState<boolean>(defaultRefundChoice);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setRefundChoice(defaultRefundChoice);
    } else {
      setReason("");
      setRefundChoice(false);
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
      notes: "",
      ...(paymentStatus !== undefined
        ? { refundConfirmed: defaultRefundChoice ? refundChoice : false }
        : {}),
    });
  };

  const formattedOrderNumber = orderNumber
    ? orderNumber.startsWith("#")
      ? orderNumber
      : `#${orderNumber}`
    : "";
  const title = formattedOrderNumber
    ? `Cancel Order ${formattedOrderNumber}`
    : "Cancel Order";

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
            className="!rounded-xl !bg-[#FFFDF8] !border-[#D9CDB8] !text-[#3B2A1E] hover:!bg-[#FAF3E6]"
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
            className="!rounded-xl"
          >
            Confirm Cancel
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          role="alert"
          className="flex items-center gap-1.5 pb-3 border-b border-[#E4D8C3]/70 text-xs font-medium text-[#B91C1C]"
        >
          <AlertTriangle
            size={15}
            className="shrink-0"
            aria-hidden="true"
          />
          <span>
            Irreversible action — updates sales totals &amp; audit log.
          </span>
        </div>

        <div>
          <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[#7A6A5A]">
            Quick-Select Reason
          </span>
          <div className="flex flex-wrap gap-2">
            {QUICK_CANCEL_REASONS.map((chip) => {
              const isSelected = trimmedReason === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  disabled={isSubmitting}
                  aria-pressed={isSelected}
                  onClick={() => setReason(chip)}
                  className={`rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors duration-120 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 ${
                    isSelected
                      ? "border-[#8B5E3C] bg-[#8B5E3C] text-white"
                      : "border-[#D9CDB8] bg-[#FAF3E6] text-[#3B2A1E] hover:bg-[#F5EEE0]"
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
              className="text-xs font-semibold text-[#3B2A1E]"
            >
              Cancellation Reason <span className="text-[#B91C1C]">*</span>
            </label>
            <span className="font-mono text-xs font-medium tabular-nums text-[#7A6A5A]">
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
            className="w-full resize-y rounded-xl border border-[#D9CDB8] bg-[#FAF3E6] p-3 text-sm text-[#3B2A1E] placeholder:text-[#7A6A5A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5E3C] disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {paymentStatus !== undefined && (
          <div
            data-testid="cancel-refund-section"
            className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6]/70 p-3 flex flex-col gap-2"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7A6A5A]">
              Refund Handling
            </span>
            {defaultRefundChoice ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  aria-pressed={refundChoice === true}
                  onClick={() => setRefundChoice(true)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    refundChoice === true
                      ? "border-[#2F5B2B] bg-[#EAF3EA] text-[#2F5B2B]"
                      : "border-[#D9CDB8] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#F5EEE0]"
                  }`}
                >
                  <div>Issue Refund</div>
                  <div className="mt-0.5 font-normal text-[11px] opacity-85">
                    {paymentStatus === "PARTIAL"
                      ? "Refund paid portion"
                      : typeof orderAmount === "number" && Number.isFinite(orderAmount)
                        ? `Refund ${formatInr(orderAmount)}`
                        : "Confirm full refund"}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  aria-pressed={refundChoice === false}
                  onClick={() => setRefundChoice(false)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    refundChoice === false
                      ? "border-[#92400E] bg-[#FEF3C7] text-[#92400E]"
                      : "border-[#D9CDB8] bg-[#FFFDF8] text-[#3B2A1E] hover:bg-[#F5EEE0]"
                  }`}
                >
                  <div>No Refund</div>
                  <div className="mt-0.5 font-normal text-[11px] opacity-85">
                    Cancel order without refund
                  </div>
                </button>
              </div>
            ) : (
              <p className="text-xs font-medium text-[#5E5042]">
                No payment was collected for this order — no refund is needed.
              </p>
            )}
          </div>
        )}
      </div>
    </PopupModal>
  );
}

export default OrderCancelModal;

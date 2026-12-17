import {
  CardPaymentIcon,
  CashTenderIcon,
  UpiQrIcon,
} from "./icons/UrqrCustomerIcons";

export type CustomerPaymentMethod = "CASH" | "UPI" | "CARD";

const PAYMENT_OPTIONS: Array<{
  id: CustomerPaymentMethod;
  label: string;
  description: string;
  Icon: typeof CashTenderIcon;
}> = [
  { id: "CASH", label: "Cash", description: "Pay cash directly to your waiter", Icon: CashTenderIcon },
  { id: "UPI", label: "UPI", description: "GPay, PhonePe, Paytm & any UPI app", Icon: UpiQrIcon },
  { id: "CARD", label: "Card", description: "Credit or Debit card", Icon: CardPaymentIcon },
];

export interface PaymentMethodSelectorProps {
  selectedMethod: CustomerPaymentMethod;
  onSelect: (method: CustomerPaymentMethod) => void;
}

/**
 * Reusable Cash / UPI / Card radio selector matching Stitch Verdant Home card styles.
 */
export function PaymentMethodSelector({
  selectedMethod,
  onSelect,
}: PaymentMethodSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Payment methods"
      className="flex flex-col gap-2.5"
    >
      {PAYMENT_OPTIONS.map((option) => {
        const Icon = option.Icon;
        const selected = selectedMethod === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={`payment-option-${option.id}`}
            onClick={() => onSelect(option.id)}
            className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] p-3 text-left transition-colors duration-100 hover:bg-[var(--urqr-surface-alt)] ${
              selected
                ? "border-2 border-[var(--urqr-primary)] bg-[var(--urqr-success-bg)]/25"
                : "border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/50"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${
                  selected
                    ? "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                    : "border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
                }`}
              >
                <Icon size={20} strokeWidth={1.65} />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="font-[var(--urqr-font-display)] text-[14px] font-semibold leading-[20px] text-[var(--urqr-text)]">
                  {option.label}
                </span>
                <span className="text-[11px] leading-[15px] text-[var(--urqr-text-muted)]">
                  {option.description}
                </span>
              </div>
            </div>

            <span
              aria-hidden="true"
              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                selected
                  ? "border-[var(--urqr-primary)]"
                  : "border-[var(--urqr-text-muted)]"
              }`}
            >
              {selected ? (
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--urqr-primary)]" />
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

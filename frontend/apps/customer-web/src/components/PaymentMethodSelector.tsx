import { Smartphone, UserCheck } from "lucide-react";
import type { CustomerPaymentCategory } from "../stores/sessionStore";
import {
  CardPaymentIcon,
  UpiQrIcon,
} from "./icons/UrqrCustomerIcons";

export type { CustomerPaymentCategory };
export type CustomerPaymentMethod = "CASH" | "UPI" | "CARD";

const SELF_PAY_OPTIONS: Array<{
  id: Exclude<CustomerPaymentMethod, "CASH">;
  label: string;
  description: string;
  badges?: string[];
  Icon: typeof UpiQrIcon;
}> = [
  {
    id: "UPI",
    label: "UPI",
    description: "Scan UPI QR or pay with GPay, PhonePe, Paytm",
    badges: ["Instant QR", "UPI App"],
    Icon: UpiQrIcon,
  },
  {
    id: "CARD",
    label: "Card",
    description: "Credit or Debit Card · Standard 3D Secure checkout",
    badges: ["Visa", "Mastercard", "RuPay"],
    Icon: CardPaymentIcon,
  },
];

export interface PaymentMethodSelectorProps {
  selectedCategory: CustomerPaymentCategory;
  selectedMethod: CustomerPaymentMethod;
  disabled?: boolean;
  selfCheckoutEnabled?: boolean;
  payAtCounterEnabled?: boolean;
  onSelectCategory: (category: CustomerPaymentCategory) => void;
  onSelect: (method: CustomerPaymentMethod) => void;
}

/**
 * Two-mode payment selector:
 * 1) Self Pay -> opens UPI & Card sub-options only
 * 2) Pay via Waiter -> notifies waiter directly (waiter asks Cash / UPI / Card face-to-face)
 */
export function PaymentMethodSelector({
  selectedCategory,
  selectedMethod,
  disabled = false,
  selfCheckoutEnabled = true,
  payAtCounterEnabled = true,
  onSelectCategory,
  onSelect,
}: PaymentMethodSelectorProps) {

  return (
    <div className="flex flex-col gap-3.5">
      <div
        role="group"
        aria-label="Payment mode category"
        className="grid grid-cols-2 gap-2 sm:gap-2.5"
      >
        <button
          type="button"
          disabled={disabled || !selfCheckoutEnabled}
          aria-pressed={selectedCategory === "SELF_PAY"}
          data-testid="payment-category-SELF_PAY"
          onClick={() => onSelectCategory("SELF_PAY")}
          className={`flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-[12px] p-2.5 sm:p-3 text-left transition-all duration-100 disabled:cursor-not-allowed disabled:opacity-70 ${
            selectedCategory === "SELF_PAY"
              ? "border-2 border-[var(--urqr-primary)] bg-[var(--urqr-success-bg)]/30 shadow-xs"
              : "border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/60 hover:bg-[var(--urqr-surface-alt)]"
          }`}
        >
          <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            <span
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${
                selectedCategory === "SELF_PAY"
                  ? "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                  : "border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
              }`}
            >
              <Smartphone size={17} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span
              className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wide ${
                selectedCategory === "SELF_PAY"
                  ? "bg-[var(--urqr-primary)]/15 text-[var(--urqr-primary-active)]"
                  : "bg-[var(--urqr-surface)] text-[var(--urqr-text-muted)]"
              }`}
            >
              UPI · Card
            </span>
          </div>
          <div className="min-w-0 w-full">
            <span className="block font-[var(--urqr-font-display)] text-[13px] sm:text-[14px] font-bold leading-[18px] text-[var(--urqr-text)]">
              Self Pay
            </span>
            <span className="mt-0.5 block text-[10.5px] sm:text-[11px] leading-[14px] text-[var(--urqr-text-muted)]">
              {selfCheckoutEnabled
                ? "Pay online directly"
                : "Disabled by restaurant"}
            </span>
          </div>
        </button>

        <button
          type="button"
          disabled={disabled || !payAtCounterEnabled}
          aria-pressed={selectedCategory === "WAITER_PAY"}
          data-testid="payment-category-WAITER_PAY"
          onClick={() => onSelectCategory("WAITER_PAY")}
          className={`flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-[12px] p-2.5 sm:p-3 text-left transition-all duration-100 disabled:cursor-not-allowed disabled:opacity-70 ${
            selectedCategory === "WAITER_PAY"
              ? "border-2 border-[#B45309] bg-[#FEF6E7]/75 shadow-xs"
              : "border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/60 hover:bg-[var(--urqr-surface-alt)]"
          }`}
        >
          <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            <span
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${
                selectedCategory === "WAITER_PAY"
                  ? "bg-[#B45309] text-white"
                  : "border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
              }`}
            >
              <UserCheck size={17} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span
              className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wide ${
                selectedCategory === "WAITER_PAY"
                  ? "bg-[#F3D9A4]/70 text-[#92400E]"
                  : "bg-[var(--urqr-surface)] text-[var(--urqr-text-muted)]"
              }`}
            >
              At Your Chair
            </span>
          </div>
          <div className="min-w-0 w-full">
            <span className="block font-[var(--urqr-font-display)] text-[13px] sm:text-[14px] font-bold leading-[18px] text-[var(--urqr-text)]">
              Pay via Waiter
            </span>
            <span className="mt-0.5 block text-[10.5px] sm:text-[11px] leading-[14px] text-[var(--urqr-text-muted)]">
              {payAtCounterEnabled
                ? "Waiter settles in person"
                : "Disabled by restaurant"}
            </span>
          </div>
        </button>
      </div>

      {selectedCategory === "SELF_PAY" && selfCheckoutEnabled ? (
        <div className="space-y-2 border-t border-[var(--urqr-border)]/70 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--urqr-text-muted)]">
            Self Pay Options (UPI &amp; Card)
          </p>

          <div
            role="radiogroup"
            aria-label="Self pay payment methods"
            className="flex flex-col gap-2.5"
          >
            {SELF_PAY_OPTIONS.map((option) => {
              const Icon = option.Icon;
              const selected = selectedMethod === option.id;
              return (
                <button
                  key={`SELF_PAY-${option.id}`}
                  type="button"
                  role="radio"
                  disabled={disabled}
                  aria-checked={selected}
                  data-testid={`payment-option-${option.id}`}
                  onClick={() => onSelect(option.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] p-3 text-left transition-colors duration-100 hover:bg-[var(--urqr-surface-alt)] disabled:cursor-not-allowed disabled:opacity-70 ${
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
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-[var(--urqr-font-display)] text-[14px] font-semibold leading-[20px] text-[var(--urqr-text)]">
                        {option.label}
                      </span>
                      <span className="text-[11px] leading-[15px] text-[var(--urqr-text-muted)]">
                        {option.description}
                      </span>
                      {option.badges ? (
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {option.badges.map((badge) => (
                            <span
                              key={badge}
                              className="rounded border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[var(--urqr-text-secondary)]"
                            >
                              {badge}
                            </span>
                          ))}
                        </div>
                      ) : null}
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
        </div>
      ) : null}
    </div>
  );
}

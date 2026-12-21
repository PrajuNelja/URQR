import { AlertCircle, Lock } from "lucide-react";
import { CardPaymentIcon } from "./icons/UrqrCustomerIcons";
import {
  detectCardNetwork,
  formatCardExpiryInput,
  formatCardNumberGroups,
  sanitizeCardCvvInput,
  type SelfPayCardFormState,
} from "../lib/cardValidation";
import { formatINR } from "../lib/money";

export interface CardDetailsFormProps {
  value: SelfPayCardFormState;
  onChange: (next: SelfPayCardFormState) => void;
  totalPaise: number;
  validationMessage?: string | null;
  onClearValidation?: () => void;
  disabled?: boolean;
}

export function CardDetailsForm({
  value,
  onChange,
  totalPaise,
  validationMessage,
  onClearValidation,
  disabled = false,
}: CardDetailsFormProps) {
  const detectedCardNetwork = detectCardNetwork(value.cardNumber);

  return (
    <div
      data-testid="self-pay-card-standard-details"
      className="flex flex-col gap-3 rounded-[14px] border border-[#DDD6FE] bg-[#F5F3FF]/65 p-3.5 sm:p-4 text-xs text-[var(--urqr-text)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6FE]/80 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <CardPaymentIcon
            size={18}
            strokeWidth={1.7}
            className="shrink-0 text-[#6D28D9]"
          />
          <span className="font-[var(--urqr-font-display)] text-sm font-bold text-[#4C1D95]">
            Credit / Debit Card Details
          </span>
        </div>
        <span
          data-testid="self-pay-card-network-badge"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DDD6FE] bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5B21B6]"
        >
          <Lock className="h-3 w-3" aria-hidden="true" />
          {detectedCardNetwork === "Card"
            ? "Visa · Mastercard · RuPay"
            : `${detectedCardNetwork} · 3DS`}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 rounded-[12px] border border-[#DDD6FE] bg-white p-3 sm:p-3.5">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="self-pay-card-holder"
            className="text-[11px] font-semibold text-[#5B21B6]"
          >
            Cardholder Name
          </label>
          <input
            id="self-pay-card-holder"
            data-testid="self-pay-card-holder-input"
            type="text"
            disabled={disabled}
            autoComplete="off"
            value={value.holderName}
            onChange={(e) => {
              onClearValidation?.();
              onChange({ ...value, holderName: e.target.value });
            }}
            placeholder="Name on card"
            className="h-10 w-full min-w-0 rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 text-xs font-medium text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none disabled:opacity-60"
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="self-pay-card-number"
              className="text-[11px] font-semibold text-[#5B21B6]"
            >
              Card Number
            </label>
            <span className="text-[10px] font-bold uppercase tracking-wide text-[#6D28D9]">
              {detectedCardNetwork}
            </span>
          </div>
          <input
            id="self-pay-card-number"
            data-testid="self-pay-card-number-input"
            type="text"
            inputMode="numeric"
            disabled={disabled}
            autoComplete="off"
            maxLength={19}
            value={value.cardNumber}
            onChange={(e) => {
              onClearValidation?.();
              onChange({
                ...value,
                cardNumber: formatCardNumberGroups(e.target.value),
              });
            }}
            placeholder="0000 0000 0000 0000"
            className="h-10 w-full min-w-0 rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold tracking-wider text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none disabled:opacity-60"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="self-pay-card-expiry"
              className="text-[11px] font-semibold text-[#5B21B6]"
            >
              Expiry
            </label>
            <input
              id="self-pay-card-expiry"
              data-testid="self-pay-card-expiry-input"
              type="text"
              inputMode="numeric"
              disabled={disabled}
              autoComplete="off"
              maxLength={5}
              value={value.expiry}
              onChange={(e) => {
                onClearValidation?.();
                onChange({
                  ...value,
                  expiry: formatCardExpiryInput(e.target.value),
                });
              }}
              placeholder="MM/YY"
              className="h-10 w-full min-w-0 rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="self-pay-card-cvv"
              className="text-[11px] font-semibold text-[#5B21B6]"
            >
              CVV / CVC
            </label>
            <input
              id="self-pay-card-cvv"
              data-testid="self-pay-card-cvv-input"
              type="password"
              inputMode="numeric"
              disabled={disabled}
              autoComplete="off"
              maxLength={4}
              value={value.cvv}
              onChange={(e) => {
                onClearValidation?.();
                onChange({
                  ...value,
                  cvv: sanitizeCardCvvInput(e.target.value),
                });
              }}
              placeholder="CVV"
              className="h-10 w-full min-w-0 rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold tracking-widest text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>
      </div>

      {validationMessage ? (
        <p
          role="status"
          data-testid="card-validation-nudge"
          className="flex items-start gap-2 rounded-[10px] border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11.5px] font-medium text-[#92400E]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{validationMessage}</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-[#DDD6FE] bg-white/85 px-3 py-2 text-[11px]">
        <span className="font-medium text-[#5B21B6]">Card Payable Total</span>
        <span className="font-mono text-sm font-extrabold tabular-nums text-[#5B21B6]">
          {formatINR(totalPaise)}
        </span>
      </div>

      <p className="text-[10.5px] leading-relaxed text-[#5B21B6]/85">
        Your card details remain encrypted in-memory for 3D Secure verification and are never saved on this device.
      </p>
    </div>
  );
}

import { useId, useState } from "react";
import { CreditCard, ShieldCheck } from "lucide-react";

import {
  WAITER_CARD_NETWORKS,
  detectWaiterCardNetwork,
  extractWaiterCardDigits,
  formatWaiterCardExpiry,
  formatWaiterCardNumberGroups,
  maskWaiterCardNumberDisplay,
  sanitizeWaiterCardAuthCode,
  type WaiterCardFormDetails,
} from "../Services/WaiterCardValidation";
import { useWaiterTabletKeyboardField } from "../Hooks/useWaiterTabletKeyboard";

export interface WaiterCardDetailsFormProps {
  testIdPrefix: "waiter-mobile" | "waiter";
  amountFormatted: string;
  cardDetails: WaiterCardFormDetails;
  onChange: (next: WaiterCardFormDetails) => void;
}

/**
 * Waiter-only interactive Card Entry form (customer or waiter enters details on the waiter device).
 * Masks card digits after blur and transmits only network + last-4 + approval code in references.
 */
export function WaiterCardDetailsForm({
  testIdPrefix,
  amountFormatted,
  cardDetails,
  onChange,
}: WaiterCardDetailsFormProps) {
  const idBase = useId();
  const [cardNumberFocused, setCardNumberFocused] = useState(false);
  const isTablet = testIdPrefix === "waiter";

  const holderKeyboard = useWaiterTabletKeyboardField(
    isTablet
      ? {
          id: "waiter-tablet-card-holder",
          label: "Cardholder name",
          onKeyPress: (key) =>
            onChange({ ...cardDetails, holderName: cardDetails.holderName + key }),
          onBackspace: () =>
            onChange({
              ...cardDetails,
              holderName: cardDetails.holderName.slice(0, -1),
            }),
          onClear: () => onChange({ ...cardDetails, holderName: "" }),
        }
      : null,
  );

  const numberKeyboard = useWaiterTabletKeyboardField(
    isTablet
      ? {
          id: "waiter-tablet-card-number",
          label: "Card number",
          onKeyPress: (key) => {
            if (!/^\d$/.test(key)) return;
            const rawDigits = extractWaiterCardDigits(
              cardDetails.cardNumber + key,
              16,
            );
            const autoNetwork = detectWaiterCardNetwork(rawDigits);
            onChange({
              ...cardDetails,
              cardNumber: rawDigits,
              ...(autoNetwork ? { network: autoNetwork } : {}),
            });
          },
          onBackspace: () => {
            const rawDigits = extractWaiterCardDigits(
              cardDetails.cardNumber,
              16,
            ).slice(0, -1);
            onChange({ ...cardDetails, cardNumber: rawDigits });
          },
          onClear: () => onChange({ ...cardDetails, cardNumber: "" }),
        }
      : null,
  );

  const expiryKeyboard = useWaiterTabletKeyboardField(
    isTablet
      ? {
          id: "waiter-tablet-card-expiry",
          label: "Card expiry",
          onKeyPress: (key) => {
            if (!/^\d$/.test(key)) return;
            onChange({
              ...cardDetails,
              expiry: formatWaiterCardExpiry(cardDetails.expiry + key),
            });
          },
          onBackspace: () => {
            const digitsOnly = cardDetails.expiry.replace(/\D/g, "").slice(0, -1);
            onChange({
              ...cardDetails,
              expiry: formatWaiterCardExpiry(digitsOnly),
            });
          },
          onClear: () => onChange({ ...cardDetails, expiry: "" }),
        }
      : null,
  );

  const authKeyboard = useWaiterTabletKeyboardField(
    isTablet
      ? {
          id: "waiter-tablet-card-auth",
          label: "Card approval code",
          onKeyPress: (key) =>
            onChange({
              ...cardDetails,
              authCode: sanitizeWaiterCardAuthCode(cardDetails.authCode + key),
            }),
          onBackspace: () =>
            onChange({
              ...cardDetails,
              authCode: cardDetails.authCode.slice(0, -1),
            }),
          onClear: () => onChange({ ...cardDetails, authCode: "" }),
        }
      : null,
  );

  const digits = extractWaiterCardDigits(cardDetails.cardNumber, 16);
  const displayedCardNumber =
    cardNumberFocused || digits.length < 4
      ? formatWaiterCardNumberGroups(digits)
      : maskWaiterCardNumberDisplay(digits);

  return (
    <div
      data-testid={`${testIdPrefix}-card-entry-form`}
      className={`w-full min-w-0 text-left ${
        isTablet
          ? "p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3"
          : "p-[16px] rounded-[12px] bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] space-y-[14px] shadow-2xs"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#E6DEC8] dark:border-[#43352A] pb-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center text-[#6D28D9] shrink-0">
            <CreditCard size={22} className="w-[22px] h-[22px] shrink-0" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#4C1D95] dark:text-[#DDD6FE] truncate">
              Card Details Verification
            </p>
            <p className="text-[10.5px] font-medium text-[#6B5A4D] dark:text-[#BFAEA0] truncate">
              Enter on waiter device &amp; approve below
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] font-mono text-xs font-extrabold text-[#5B21B6] tabular-nums shrink-0">
          {amountFormatted}
        </span>
      </div>

      {/* Card Network Selector */}
      <div className="space-y-1">
        <span className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block">
          Card Network
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {WAITER_CARD_NETWORKS.map((network) => {
            const active = cardDetails.network === network;
            return (
              <button
                key={network}
                type="button"
                data-testid={`${testIdPrefix}-card-network-${network}`}
                aria-pressed={active}
                onClick={() => onChange({ ...cardDetails, network })}
                className={`py-2 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  active
                    ? "border-[#6D28D9] bg-[#F5F3FF] text-[#5B21B6] shadow-2xs"
                    : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-[#6B5A4D] dark:text-[#BFAEA0]"
                }`}
              >
                {network}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cardholder Name */}
      <div className="space-y-1">
        <label
          htmlFor={`${idBase}-holder`}
          className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block"
        >
          Cardholder Name
        </label>
        <input
          id={`${idBase}-holder`}
          data-testid={`${testIdPrefix}-card-holder-input`}
          type="text"
          autoComplete="off"
          value={cardDetails.holderName}
          onFocus={holderKeyboard.open}
          onClick={holderKeyboard.open}
          onChange={(e) =>
            onChange({ ...cardDetails, holderName: e.target.value })
          }
          placeholder="Cardholder full name"
          className="w-full h-10 px-3 rounded-xl border border-[#D8CBB8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#1F1813] text-xs font-medium text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] focus:border-[#6D28D9] focus:bg-[#FFFDF9] focus:outline-none"
        />
      </div>

      {/* Card Number (masked when blurred) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`${idBase}-number`}
            className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]"
          >
            Card Number
          </label>
          {digits.length >= 4 && (
            <span className="text-[11px] font-mono font-bold text-[#5B21B6]">
              •••• {digits.slice(-4)}
            </span>
          )}
        </div>
        <input
          id={`${idBase}-number`}
          data-testid={`${testIdPrefix}-card-number-input`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={23}
          value={displayedCardNumber}
          onFocus={() => {
            setCardNumberFocused(true);
            numberKeyboard.open();
          }}
          onClick={numberKeyboard.open}
          onBlur={() => setCardNumberFocused(false)}
          onChange={(e) => {
            const rawDigits = extractWaiterCardDigits(e.target.value, 16);
            const autoNetwork = detectWaiterCardNetwork(rawDigits);
            onChange({
              ...cardDetails,
              cardNumber: rawDigits,
              ...(autoNetwork ? { network: autoNetwork } : {}),
            });
          }}
          placeholder="0000 0000 0000 0000"
          className="w-full h-10 px-3 rounded-xl border border-[#D8CBB8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#1F1813] text-xs font-mono font-semibold tracking-wider text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] placeholder:font-sans focus:border-[#6D28D9] focus:bg-[#FFFDF9] focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label
            htmlFor={`${idBase}-expiry`}
            className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block"
          >
            Expiry
          </label>
          <input
            id={`${idBase}-expiry`}
            data-testid={`${testIdPrefix}-card-expiry-input`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            value={cardDetails.expiry}
            onFocus={expiryKeyboard.open}
            onClick={expiryKeyboard.open}
            onChange={(e) =>
              onChange({
                ...cardDetails,
                expiry: formatWaiterCardExpiry(e.target.value),
              })
            }
            placeholder="MM/YY"
            className="w-full h-10 px-3 rounded-xl border border-[#D8CBB8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#1F1813] text-xs font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] placeholder:font-sans focus:border-[#6D28D9] focus:bg-[#FFFDF9] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idBase}-auth`}
            className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block"
          >
            Approval / Auth Code
          </label>
          <input
            id={`${idBase}-auth`}
            data-testid={`${testIdPrefix}-card-auth-input`}
            type="text"
            autoComplete="off"
            maxLength={12}
            value={cardDetails.authCode}
            onFocus={authKeyboard.open}
            onClick={authKeyboard.open}
            onChange={(e) =>
              onChange({
                ...cardDetails,
                authCode: sanitizeWaiterCardAuthCode(e.target.value),
              })
            }
            placeholder="Enter 6-digit auth / approval code"
            className="w-full h-10 px-3 rounded-xl border border-[#D8CBB8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#1F1813] text-xs font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] placeholder:font-sans focus:border-[#6D28D9] focus:bg-[#FFFDF9] focus:outline-none"
          />
        </div>
      </div>

      <p className="flex items-center gap-2.5 pt-2.5 border-t border-[#E6DEC8] dark:border-[#43352A] text-[11px] leading-snug text-[#5B21B6]/90 dark:text-[#C4B5FD]">
        <ShieldCheck size={22} className="w-[22px] h-[22px] shrink-0 text-[#6D28D9] dark:text-[#C4B5FD]" aria-hidden="true" />
        <span>
          Customer screen shows <strong>Payment Processing by Card</strong>. Only network, last 4 digits, and approval code are saved to the bill.
        </span>
      </p>
    </div>
  );
}

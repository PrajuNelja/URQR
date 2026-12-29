import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  Keyboard,
  Smartphone,
  Users,
} from "lucide-react";

import { Button } from "../../../components/Buttons/Button";
import {
  ChairSplitOnlineWarningBanner,
  StaffChairSplitStatusCard,
} from "../../../components/Dashboard/StaffChairSplitStatusCard";
import { formatInr, type OrderView } from "../../Table_Management/Types/Orders";
import { formatWaiterFloorChairLabel } from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
} from "../Config/WaiterTabletThemeConfig";
import type { PaymentSettlementMode } from "../Types/waiterTablet.types";
import {
  getCustomerBillCallMeta,
  type CustomerBillSettlementMode,
} from "../Services/WaiterTabletApiHelpers";
import {
  createEmptyWaiterCardDetails,
  type WaiterCardFormDetails,
} from "../Services/WaiterCardValidation";
import { WaiterCardDetailsForm } from "./WaiterCardDetailsForm";
import { WaiterPaymentBreakdownCard } from "./WaiterPaymentBreakdownCard";
import { WaiterTabletDrawerCloseButton } from "./WaiterTabletDrawerCloseButton";
import { useWaiterTabletKeyboardField } from "../Hooks/useWaiterTabletKeyboard";

export interface WaiterTabletPaymentPanelProps {
  tableCode: string;
  chairCodeForSplit?: string;
  allowWriteOff?: boolean;
  onWriteOffSuccess?: () => void;
  paymentOrders: OrderView[];
  paymentTotal: number;
  paymentSubtotal: number;
  paymentDiscountTotal?: number;
  paymentTaxTotal: number;
  paymentPaidTotal?: number;
  hasOutstandingOrders: boolean;
  isCustomerCashRequested?: boolean;
  isSplitCashRequested?: boolean;
  customerRequestedMode?: CustomerBillSettlementMode | null;
  paymentMode: PaymentSettlementMode;
  onPaymentModeChange: (mode: PaymentSettlementMode) => void;
  paymentRef: string;
  onPaymentRefChange: (val: string) => void;
  cardDetails?: WaiterCardFormDetails;
  onCardDetailsChange?: (next: WaiterCardFormDetails) => void;
  cashTendered: string;
  onCashTenderedChange: (val: string) => void;
  cashShort: number;
  cashChange: number;
  upiQrUri?: string | null;
  paymentError: string | null;
  isSubmitting: boolean;
  canConfirm: boolean;
  onBack: () => void;
  onConfirm: () => void;
}

export function WaiterTabletPaymentPanel({
  tableCode,
  chairCodeForSplit,
  allowWriteOff = false,
  onWriteOffSuccess,
  paymentOrders,
  paymentTotal,
  paymentSubtotal,
  paymentDiscountTotal = 0,
  paymentTaxTotal,
  paymentPaidTotal = 0,
  hasOutstandingOrders,
  isCustomerCashRequested = false,
  isSplitCashRequested = false,
  customerRequestedMode = null,
  paymentMode,
  onPaymentModeChange,
  paymentRef,
  onPaymentRefChange,
  cardDetails,
  onCardDetailsChange,
  cashTendered,
  onCashTenderedChange,
  cashShort,
  cashChange,
  upiQrUri = null,
  paymentError,
  isSubmitting,
  canConfirm,
  onBack,
  onConfirm,
}: WaiterTabletPaymentPanelProps) {
  const resolvedRequestedMode: CustomerBillSettlementMode | null =
    customerRequestedMode ?? null;
  const [activeTab, setActiveTab] = useState<"collect" | "split">(
    isSplitCashRequested || paymentPaidTotal > 0 ? "split" : "collect",
  );
  const effectiveChairCode =
    chairCodeForSplit?.trim() ||
    (!/^#?ORD-/i.test(tableCode.trim()) ? tableCode.trim() : "");

  const upiRefKeyboard = useWaiterTabletKeyboardField(
    paymentMode === "UPI"
      ? {
          id: "waiter-tablet-upi-ref",
          label: "UPI reference number",
          onKeyPress: (key) => onPaymentRefChange(paymentRef + key),
          onBackspace: () => onPaymentRefChange(paymentRef.slice(0, -1)),
          onClear: () => onPaymentRefChange(""),
        }
      : null,
  );

  const cashKeyboard = useWaiterTabletKeyboardField(
    paymentMode === "CASH"
      ? {
          id: "waiter-tablet-cash-tendered",
          label: "Cash tendered",
          onKeyPress: (key) => {
            if (/^[0-9.]$/.test(key)) {
              onCashTenderedChange(cashTendered + key);
            }
          },
          onBackspace: () => onCashTenderedChange(cashTendered.slice(0, -1)),
          onClear: () => onCashTenderedChange(""),
        }
      : null,
  );
  const requestedCallMeta = isCustomerCashRequested
    ? getCustomerBillCallMeta({
        requestType: "BILL_SETTLEMENT",
        message: resolvedRequestedMode
          ? `${resolvedRequestedMode} Settlement Requested`
          : "Pay via Waiter Requested",
      })
    : resolvedRequestedMode
      ? getCustomerBillCallMeta({
          requestType: "BILL_SETTLEMENT",
          message: `${resolvedRequestedMode} Settlement Requested`,
        })
      : null;
  const shouldUseCustomerAccent = Boolean(
    requestedCallMeta &&
      (requestedCallMeta.requestedMode === null ||
        requestedCallMeta.requestedMode === paymentMode),
  );

  return (
    <div
      role="region"
      aria-label="Payment settlement"
      data-testid="waiter-payment-modal"
      className={`h-full min-h-0 flex-1 flex flex-col overflow-hidden rounded-2xl shadow-xs ${WAITER_THEME.surfaceCard}`}
    >
      <header className="shrink-0 px-5 py-4 bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to order"
            data-testid="waiter-payment-back-btn"
            className="w-9 h-9 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h3 className={WAITER_TYPOGRAPHY.pageTitle}>
              Payment
            </h3>
            <p className={`${WAITER_TYPOGRAPHY.monoLabel} break-words`}>
              {formatWaiterFloorChairLabel(tableCode)} •{" "}
              {paymentOrders.length > 1
                ? `Single Chair Bill (${paymentOrders.length} orders)`
                : paymentOrders.map((order) => `#${order.orderNumber}`).join(", ")}
            </p>
          </div>
        </div>
        <WaiterTabletDrawerCloseButton
          onClick={onBack}
          ariaLabel="Close payment settlement modal"
        />
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden space-y-[16px] p-5 min-w-0">
        {effectiveChairCode && (
          <div
            role="tablist"
            aria-label="Payment and chair split view"
            className="grid grid-cols-2 gap-1 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] p-1 dark:border-[#43352A] dark:bg-[#2E241C]"
          >
            <button
              type="button"
              role="tab"
              data-testid="waiter-payment-tab-collect"
              aria-selected={activeTab === "collect"}
              onClick={() => setActiveTab("collect")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "collect"
                  ? "bg-[#FFFDF9] text-[#2B1F17] shadow-2xs dark:bg-[#251D17] dark:text-[#F5EEE0]"
                  : "text-[#78695B] hover:text-[#2B1F17] dark:text-[#BFAEA0]"
              }`}
            >
              Collect Payment
            </button>
            <button
              type="button"
              role="tab"
              data-testid="waiter-payment-tab-split"
              aria-selected={activeTab === "split"}
              onClick={() => setActiveTab("split")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "split"
                  ? "bg-[#FFFDF9] text-[#8A5634] shadow-2xs dark:bg-[#251D17] dark:text-[#F5EEE0]"
                  : "text-[#78695B] hover:text-[#2B1F17] dark:text-[#BFAEA0]"
              }`}
            >
              <Users size={13} aria-hidden="true" />
              <span>Split Status</span>
            </button>
          </div>
        )}
        <div className={`p-[16px] flex flex-wrap items-center justify-between gap-3 ${WAITER_THEME.summaryDarkBox}`}>
          <div>
            <span className="text-xs text-[#D7CBB5]">Total Payable</span>
            <div className="text-2xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
              {formatInr(paymentTotal)}
            </div>
          </div>
          {hasOutstandingOrders && (
            <div className="text-right text-[11px] font-mono text-[#D7CBB5] tabular-nums">
              <p>Sub {formatInr(paymentSubtotal)}</p>
              {paymentDiscountTotal > 0 && (
                <p>Disc −{formatInr(paymentDiscountTotal)}</p>
              )}
              <p>Tax {formatInr(paymentTaxTotal)}</p>
              {paymentPaidTotal > 0 && (
                <p>Paid −{formatInr(paymentPaidTotal)}</p>
              )}
            </div>
          )}
        </div>

        {paymentOrders.length > 1 && (
          <div
            data-testid="waiter-single-chair-bill-banner"
            className="flex flex-col gap-1.5 rounded-xl border border-[#DFCBB3] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] px-3.5 py-2.5 text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]"
          >
            <span>Single Chair Bill ({paymentOrders.length} orders combined)</span>
            <div className="flex flex-wrap gap-1.5">
              {paymentOrders.map((o) => (
                <span
                  key={o.id}
                  className="rounded-md border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] px-2 py-0.5 font-mono text-[11px] font-bold text-[#5C3D26] dark:text-[#E6D8C8] break-all"
                >
                  #{o.orderNumber}
                </span>
              ))}
            </div>
          </div>
        )}

        {activeTab === "split" && effectiveChairCode ? (
          <StaffChairSplitStatusCard
            chairCode={effectiveChairCode}
            allowWriteOff={allowWriteOff}
            onWriteOffSuccess={onWriteOffSuccess}
            variant="tablet"
          />
        ) : (
        <>

        {paymentPaidTotal > 0 && (
          <div
            data-testid="waiter-split-partial-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3.5 py-2 text-xs font-bold text-[#92400E]"
          >
            <span>Split Bill Partially Paid ({formatInr(paymentPaidTotal)} paid)</span>
            <span className="font-mono font-extrabold tabular-nums">
              Remaining: {formatInr(paymentTotal)}
            </span>
          </div>
        )}

        {effectiveChairCode && (
          <ChairSplitOnlineWarningBanner chairCode={effectiveChairCode} />
        )}

        <WaiterPaymentBreakdownCard
          testId="waiter-payment-bill-breakdown"
          paymentOrders={paymentOrders}
          paymentSubtotal={paymentSubtotal}
          paymentDiscountTotal={paymentDiscountTotal}
          paymentTaxTotal={paymentTaxTotal}
          paymentPaidTotal={paymentPaidTotal}
          paymentTotal={paymentTotal}
          variant="tablet"
        />

        {requestedCallMeta && (
          <div
            data-testid="waiter-customer-mode-banner"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold min-w-0 break-words [overflow-wrap:anywhere] ${requestedCallMeta.innerBoxClass} ${requestedCallMeta.titleTextClass}`}
          >
            {requestedCallMeta.customerModeHint}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: "UPI", label: "UPI / QR", Icon: Smartphone },
              { id: "CASH", label: "Cash", Icon: Banknote },
              { id: "CARD", label: "Card", Icon: CreditCard },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = paymentMode === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`waiter-pay-mode-${id}`}
                aria-pressed={active}
                onClick={() => onPaymentModeChange(id)}
                className={`py-3 px-2 rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1.5 cursor-pointer transition ${
                  active
                    ? "border-2 border-[#8A5634] bg-[#F5ECE4] dark:bg-[#382A20] text-[#8A5634] dark:text-[#F5EEE0]"
                    : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] text-[#2B1F17] dark:text-[#E6D8C8]"
                }`}
              >
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    active
                      ? "bg-[#FFFDF9] text-[#8A5634] border border-[#8A5634]/20"
                      : "bg-[#FFFDF9]/80 text-[#78695B] border border-[#E6DEC8]"
                  }`}
                >
                  <Icon size={24} className="w-6 h-6 shrink-0" aria-hidden="true" />
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {paymentMode === "UPI" && (
          <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
            <div className="inline-flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#E6DEC8] bg-white p-2.5 shadow-2xs">
              <QRCodeSVG
                value={
                  upiQrUri ||
                  `upi://pay?pa=urqr@upi&pn=URQR&am=${paymentTotal.toFixed(2)}&cu=INR`
                }
                size={110}
                level="M"
                includeMargin={false}
                role="img"
                aria-label={`Waiter UPI QR code for ${formatInr(paymentTotal)}`}
              />
              <span className="text-[11px] font-mono font-extrabold text-[#8A5634] tabular-nums">
                {formatInr(paymentTotal)}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">
              UPI QR is synced to the customer chair screen
            </p>
            <div className="relative">
              <input
                type="text"
                value={paymentRef}
                onFocus={upiRefKeyboard.open}
                onClick={upiRefKeyboard.open}
                onChange={(e) => onPaymentRefChange(e.target.value)}
                placeholder="e.g. 418293012931"
                aria-label="UPI reference number"
                className="w-full px-3 py-2 pr-9 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={upiRefKeyboard.toggle}
                aria-label="Toggle touch keyboard for UPI reference"
                aria-pressed={upiRefKeyboard.isActive}
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer ${
                  upiRefKeyboard.isActive
                    ? "text-[#8A5634]"
                    : "text-[#78695B] hover:text-[#2B1F17]"
                }`}
              >
                <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {paymentMode === "CASH" && (
          <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#E6DEC8] dark:border-[#43352A] pb-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#EEF7F0] border border-[#CBE3D1] flex items-center justify-center text-[#2A7B46] shrink-0">
                  <Banknote size={22} className="w-[22px] h-[22px] shrink-0" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
                    Cash Payment
                  </p>
                  <p className="text-[10.5px] font-medium text-[#6B5A4D] dark:text-[#BFAEA0]">
                    Enter cash received &amp; return change
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#EEF7F0] border border-[#CBE3D1] font-mono text-xs font-extrabold text-[#2A7B46] tabular-nums shrink-0">
                {formatInr(paymentTotal)}
              </span>
            </div>
            <div>
              <label
                htmlFor="waiter-cash-tendered"
                className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] block mb-1"
              >
                Cash Tendered (₹)
              </label>
              <div className="relative">
                <input
                  id="waiter-cash-tendered"
                  type="text"
                  inputMode="decimal"
                  value={cashTendered}
                  onFocus={() => {
                    if (/^0+(?:\.0+)?$/.test(cashTendered.trim())) {
                      onCashTenderedChange("");
                    }
                    cashKeyboard.open();
                  }}
                  onClick={cashKeyboard.open}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "" || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                      onCashTenderedChange(val);
                    }
                  }}
                  placeholder={String(Math.ceil(paymentTotal))}
                  className="w-full px-3 py-2 pr-9 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-sm font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] focus:placeholder:text-transparent focus:border-[#8A5634] focus:outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cashKeyboard.toggle}
                  aria-label="Toggle touch keyboard for cash tendered"
                  aria-pressed={cashKeyboard.isActive}
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer ${
                    cashKeyboard.isActive
                      ? "text-[#8A5634]"
                      : "text-[#78695B] hover:text-[#2B1F17]"
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Exact", val: paymentTotal },
                { label: "₹500", val: 500 },
                { label: "₹1,000", val: 1000 },
                { label: "₹2,000", val: 2000 },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => onCashTenderedChange(String(chip.val))}
                  className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-mono font-bold hover:bg-[#F5ECE4] cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold">
              <span className="text-[#78695B] dark:text-[#BFAEA0]">
                {cashTendered && cashShort > 0
                  ? "Remaining Due:"
                  : "Change to return:"}
              </span>
              <span
                className={`text-sm font-mono font-extrabold tabular-nums ${
                  cashTendered && cashShort > 0
                    ? "text-[#B45309]"
                    : "text-[#2A7B46]"
                }`}
              >
                {formatInr(cashTendered && cashShort > 0 ? cashShort : cashChange)}
              </span>
            </div>
          </div>
        )}

        {paymentMode === "CARD" && (
          <WaiterCardDetailsForm
            testIdPrefix="waiter"
            amountFormatted={formatInr(paymentTotal)}
            cardDetails={cardDetails ?? createEmptyWaiterCardDetails()}
            onChange={(next) => onCardDetailsChange?.(next)}
          />
        )}
        </>
        )}
      </div>

      {activeTab === "collect" && (
      <footer className="shrink-0 space-y-3 border-t border-[#E6DEC8] bg-[#FAF3E6] px-4 lg:px-5 py-3.5 lg:py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
        {paymentError && (
          <p
            role="alert"
            data-testid="waiter-payment-error"
            className={WAITER_THEME.errorBanner}
          >
            {paymentError}
          </p>
        )}

        <Button
          type="button"
          variant="primary"
          fullWidth
          data-testid="waiter-confirm-payment-btn"
          disabled={!canConfirm || isSubmitting}
          isLoading={isSubmitting}
          onClick={onConfirm}
          leftIcon={<Check size={16} className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />}
          className={`!min-h-[46px] !h-auto !py-2.5 !px-3.5 !rounded-2xl !text-[#FFFDF9] !text-xs sm:!text-sm !font-extrabold !whitespace-normal !text-center !leading-snug ${
            shouldUseCustomerAccent && requestedCallMeta
              ? requestedCallMeta.confirmButtonClass
              : "!bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46]"
          }`}
        >
          {isSubmitting
            ? "Processing Payment..."
            : shouldUseCustomerAccent && requestedCallMeta
              ? requestedCallMeta.paymentConfirmLabel(formatInr(paymentTotal), paymentMode)
              : paymentMode === "CARD"
                ? `Confirm & Approve Card Payment (${formatInr(paymentTotal)})`
                : paymentMode === "UPI"
                  ? `Confirm UPI Received (${formatInr(paymentTotal)})`
                  : `Confirm Cash Payment (${formatInr(paymentTotal)})`}
        </Button>
      </footer>
      )}
    </div>
  );
}

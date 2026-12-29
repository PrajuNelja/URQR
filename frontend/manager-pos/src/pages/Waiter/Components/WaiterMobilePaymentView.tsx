import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Armchair,
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  Smartphone,
  Users,
} from "lucide-react";

import { Button } from "../../../components/Buttons/Button";
import {
  ChairSplitOnlineWarningBanner,
  StaffChairSplitStatusCard,
} from "../../../components/Dashboard/StaffChairSplitStatusCard";
import { formatInr, type OrderView } from "../../Table_Management/Types/Orders";
import {
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
  formatWaiterFloorChairLabel,
} from "../Config/WaiterMobileConfig";
import type { PaymentSettlementMode } from "../Types/waiterMobile.types";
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

export interface WaiterMobilePaymentViewProps {
  chairCode: string;
  paymentOrders: OrderView[];
  paymentTotal: number;
  paymentSubtotal: number;
  paymentDiscountTotal?: number;
  paymentTaxTotal: number;
  paymentPaidTotal?: number;
  hasOutstandingOrders: boolean;
  isCustomerCashRequested?: boolean;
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
  onBackToOrder: () => void;
  onConfirm: () => void;
}

export function WaiterMobilePaymentView({
  chairCode,
  paymentOrders,
  paymentTotal,
  paymentSubtotal,
  paymentDiscountTotal = 0,
  paymentTaxTotal,
  paymentPaidTotal = 0,
  hasOutstandingOrders,
  isCustomerCashRequested = false,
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
  onBackToOrder,
  onConfirm,
}: WaiterMobilePaymentViewProps) {
  const [activeTab, setActiveTab] = useState<"collect" | "split">(
    paymentPaidTotal > 0 ? "split" : "collect",
  );
  const resolvedRequestedMode: CustomerBillSettlementMode | null =
    customerRequestedMode ?? null;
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
  const chairLabel = formatWaiterFloorChairLabel(chairCode);

  return (
    <section
      role="region"
      aria-label="Mobile payment settlement"
      data-testid="waiter-mobile-payment-screen"
      className="h-[calc(100dvh-var(--pos-network-banner-height,0px))] w-full max-w-full overflow-x-hidden flex flex-col bg-[#FAF3E6] dark:bg-[#1A1410]"
    >
      {/* Pinned Top Header: Icon-only Back + Chair Pill + Order Numbers */}
      <header className="shrink-0 w-full bg-[#FFFDF9]/98 dark:bg-[#251D17]/98 border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)] shadow-2xs">
        <div className="w-full max-w-2xl mx-auto px-[16px] py-[12px] flex items-center gap-[10px] min-w-0">
          <button
            type="button"
            data-testid="waiter-mobile-payment-back-btn"
            onClick={onBackToOrder}
            aria-label="Back to Order"
            className="w-10 h-10 rounded-[10px] bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <ArrowLeft size={20} strokeWidth={2.2} aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className={WAITER_TYPOGRAPHY.pageTitle}>Payment</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#FAF3E6] border border-[#E6DEC8] text-[11px] font-extrabold text-[#8A5634] shrink-0">
                <Armchair size={12} aria-hidden="true" />
                <span>{chairLabel}</span>
              </span>
            </div>
            <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap truncate mt-0.5">
              {paymentOrders.length > 1
                ? `Single Chair Bill (${paymentOrders.length} orders)`
                : paymentOrders.length > 0
                  ? paymentOrders.map((order) => `#${order.orderNumber}`).join(", ")
                  : "Ready for settlement"}
            </p>
          </div>
        </div>
      </header>

      {/* Scrollable Middle Payment Methods & Method Panel */}
      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full max-w-2xl mx-auto px-[16px] py-[16px] space-y-[16px] [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {chairCode && (
          <div
            role="tablist"
            aria-label="Mobile payment and split status"
            className="grid grid-cols-2 gap-1 rounded-[12px] border border-[#E6DEC8] bg-[#FFFDF9] p-1 dark:border-[#43352A] dark:bg-[#251D17]"
          >
            <button
              type="button"
              role="tab"
              data-testid="waiter-mobile-payment-tab-collect"
              aria-selected={activeTab === "collect"}
              onClick={() => setActiveTab("collect")}
              className={`rounded-[9px] px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "collect"
                  ? "bg-[#8A5634] text-[#FFFDF9] shadow-2xs"
                  : "text-[#78695B] dark:text-[#BFAEA0]"
              }`}
            >
              Collect Payment
            </button>
            <button
              type="button"
              role="tab"
              data-testid="waiter-mobile-payment-tab-split"
              aria-selected={activeTab === "split"}
              onClick={() => setActiveTab("split")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "split"
                  ? "bg-[#8A5634] text-[#FFFDF9] shadow-2xs"
                  : "text-[#78695B] dark:text-[#BFAEA0]"
              }`}
            >
              <Users size={13} aria-hidden="true" />
              <span>Split Status</span>
            </button>
          </div>
        )}
        {/* Hero Amount Summary Card */}
        <div className="w-full min-w-0 rounded-[12px] bg-[#2B1F17] text-[#FFFDF9] p-[16px] space-y-[10px] shadow-sm">
          <div className="flex items-baseline justify-between gap-3 min-w-0">
            <span className="text-xs font-semibold text-[#D7CBB5]">
              Total Payable
            </span>
            <span className="text-2xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
              {formatInr(paymentTotal)}
            </span>
          </div>

          {hasOutstandingOrders && (
            <div className="pt-[10px] border-t border-[#4A3B31] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#D7CBB5] tabular-nums">
              <span>Subtotal {formatInr(paymentSubtotal)}</span>
              {paymentDiscountTotal > 0 && (
                <span>Disc −{formatInr(paymentDiscountTotal)}</span>
              )}
              <span>Taxes {formatInr(paymentTaxTotal)}</span>
              {paymentPaidTotal > 0 && (
                <span>Paid −{formatInr(paymentPaidTotal)}</span>
              )}
            </div>
          )}
        </div>

        {paymentOrders.length > 1 && (
          <div
            data-testid="waiter-mobile-single-chair-bill-banner"
            className="flex flex-col gap-1.5 rounded-[12px] border border-[#DFCBB3] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] px-3.5 py-2.5 text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]"
          >
            <span>Single Chair Bill ({paymentOrders.length} orders combined)</span>
            <div className="flex flex-wrap gap-1.5">
              {paymentOrders.map((o) => (
                <span
                  key={o.id}
                  className="rounded-md border border-[#E6DEC8] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] px-2 py-0.5 font-mono text-[11px] font-bold text-[#5C3D26] dark:text-[#E6D8C8] break-all"
                >
                  #{o.orderNumber}
                </span>
              ))}
            </div>
          </div>
        )}

        {activeTab === "split" && chairCode ? (
          <StaffChairSplitStatusCard chairCode={chairCode} variant="mobile" />
        ) : (
        <>

        {paymentPaidTotal > 0 && (
          <div
            data-testid="waiter-mobile-split-partial-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] px-3.5 py-2.5 text-xs font-bold text-[#92400E]"
          >
            <span>Split Bill Partially Paid ({formatInr(paymentPaidTotal)} paid)</span>
            <span className="font-mono font-extrabold tabular-nums">
              Remaining: {formatInr(paymentTotal)}
            </span>
          </div>
        )}

        {chairCode && (
          <ChairSplitOnlineWarningBanner chairCode={chairCode} />
        )}

        <WaiterPaymentBreakdownCard
          testId="waiter-mobile-payment-bill-breakdown"
          paymentOrders={paymentOrders}
          paymentSubtotal={paymentSubtotal}
          paymentDiscountTotal={paymentDiscountTotal}
          paymentTaxTotal={paymentTaxTotal}
          paymentPaidTotal={paymentPaidTotal}
          paymentTotal={paymentTotal}
          variant="mobile"
        />

        {requestedCallMeta && (
          <div
            data-testid="waiter-mobile-customer-mode-banner"
            className={`rounded-[12px] border px-3.5 py-2.5 text-xs font-semibold min-w-0 break-words [overflow-wrap:anywhere] ${requestedCallMeta.innerBoxClass} ${requestedCallMeta.titleTextClass}`}
          >
            {requestedCallMeta.customerModeHint}
          </div>
        )}

        {/* Method Selector Grid */}
        <div className="w-full space-y-[10px] min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#78695B] dark:text-[#BFAEA0]">
            Select Payment Method
          </p>
          <div className="grid grid-cols-3 gap-[8px] sm:gap-[10px] w-full">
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
                  data-testid={`waiter-mobile-pay-mode-${id}`}
                  aria-pressed={active}
                  onClick={() => onPaymentModeChange(id)}
                  className={`relative py-[12px] sm:py-[14px] px-[6px] sm:px-[8px] rounded-[12px] border font-bold text-[11px] sm:text-xs flex flex-col items-center justify-center gap-[6px] cursor-pointer transition min-w-0 ${
                    active
                      ? "border-2 border-[#8A5634] bg-[#FFFDF9] dark:bg-[#382A20] text-[#8A5634] dark:text-[#F5EEE0] ring-2 ring-[#8A5634]/15 shadow-xs"
                      : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9]/85 dark:bg-[#2E241C] text-[#78695B] dark:text-[#E6D8C8]"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-[4px] right-[4px] sm:top-[6px] sm:right-[6px] w-[16px] h-[16px] sm:w-[18px] sm:h-[18px] rounded-full bg-[#8A5634] text-[#FFFDF9] flex items-center justify-center"
                    >
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                  <span
                    className={`w-[42px] h-[42px] rounded-[12px] flex items-center justify-center shrink-0 ${
                      active
                        ? "bg-[#FAF3E6] text-[#8A5634]"
                        : "bg-[#FAF3E6]/75 text-[#78695B]"
                    }`}
                  >
                    <Icon size={24} className="w-6 h-6 shrink-0" aria-hidden="true" />
                  </span>
                  <span className="truncate max-w-full">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Payment Method Details */}
        {paymentMode === "UPI" && (
          <div className="w-full min-w-0 p-[16px] rounded-[12px] bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] space-y-[14px] shadow-2xs">
            <div className="flex flex-col items-center text-center gap-[10px]">
              <div className="inline-flex flex-col items-center justify-center gap-1.5 rounded-[12px] border border-[#E6DEC8] bg-white p-3 shadow-2xs">
                <QRCodeSVG
                  value={
                    upiQrUri ||
                    `upi://pay?pa=urqr@upi&pn=URQR&am=${paymentTotal.toFixed(2)}&cu=INR`
                  }
                  size={120}
                  level="M"
                  includeMargin={false}
                  role="img"
                  aria-label={`Waiter UPI QR code for ${formatInr(paymentTotal)}`}
                />
                <span className="text-[11px] font-mono font-extrabold text-[#8A5634] tabular-nums">
                  {formatInr(paymentTotal)}
                </span>
              </div>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] leading-relaxed max-w-[260px]">
                UPI QR is synced to the customer chair screen. Enter UTR if available.
              </p>
            </div>

            <div className="space-y-[6px] pt-[12px] border-t border-[#E6DEC8]/70 dark:border-[#43352A]">
              <label
                htmlFor="waiter-mobile-upi-ref"
                className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block"
              >
                UTR / Reference Number (Optional)
              </label>
              <input
                id="waiter-mobile-upi-ref"
                type="text"
                value={paymentRef}
                onChange={(e) => onPaymentRefChange(e.target.value)}
                placeholder="e.g. 418293012931"
                aria-label="UPI reference number"
                className="w-full h-[44px] px-[14px] rounded-[10px] border border-[#D8CBB8] dark:border-[#43352A] bg-[#FAF3E6]/70 dark:bg-[#1F1813] text-sm font-mono text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] placeholder:font-sans placeholder:text-xs focus:border-[#8A5634] focus:bg-[#FFFDF9] focus:outline-none"
              />
            </div>
          </div>
        )}

        {paymentMode === "CASH" && (
          <div className="w-full min-w-0 p-[16px] rounded-[12px] bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] space-y-[14px] shadow-2xs">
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
            <div className="space-y-[6px]">
              <label
                htmlFor="waiter-mobile-cash-tendered"
                className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] block"
              >
                Cash Tendered (₹)
              </label>
              <input
                id="waiter-mobile-cash-tendered"
                type="text"
                inputMode="decimal"
                value={cashTendered}
                onFocus={() => {
                  if (/^0+(?:\.0+)?$/.test(cashTendered.trim())) {
                    onCashTenderedChange("");
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "" || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                    onCashTenderedChange(val);
                  }
                }}
                placeholder={`Enter amount (e.g. ${Math.ceil(paymentTotal)})`}
                className="w-full h-[46px] px-[14px] rounded-[10px] border border-[#D8CBB8] dark:border-[#43352A] bg-[#FAF3E6]/70 dark:bg-[#1F1813] text-base font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#9E8E7E] placeholder:font-sans placeholder:text-xs placeholder:font-medium focus:placeholder:text-transparent focus:border-[#8A5634] focus:bg-[#FFFDF9] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-[8px]">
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
                  className="py-[9px] px-[4px] rounded-[10px] bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-mono font-bold hover:bg-[#F5ECE4] cursor-pointer text-center truncate"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div
              className={`rounded-[10px] px-[14px] py-[10px] border flex items-center justify-between text-xs font-bold ${
                cashTendered && cashShort > 0
                  ? "bg-[#FEF6E7] border-[#F3D9A4] text-[#92400E]"
                  : "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]"
              }`}
            >
              <span>
                {cashTendered && cashShort > 0
                  ? "Remaining Due"
                  : "Change to return"}
              </span>
              <span className="text-sm font-mono font-extrabold tabular-nums">
                {formatInr(cashTendered && cashShort > 0 ? cashShort : cashChange)}
              </span>
            </div>
          </div>
        )}

        {paymentMode === "CARD" && (
          <WaiterCardDetailsForm
            testIdPrefix="waiter-mobile"
            amountFormatted={formatInr(paymentTotal)}
            cardDetails={cardDetails ?? createEmptyWaiterCardDetails()}
            onChange={(next) => onCardDetailsChange?.(next)}
          />
        )}
        </>
        )}
      </main>

      {/* Pinned Confirm Payment Footer */}
      {activeTab === "collect" && (
      <footer className="shrink-0 w-full border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-[16px] pt-[12px] pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-xs">
        <div className="w-full max-w-2xl mx-auto space-y-[10px] min-w-0">
          {paymentError && (
            <p
              role="alert"
              data-testid="waiter-mobile-payment-error"
              className={WAITER_THEME.errorBanner}
            >
              {paymentError}
            </p>
          )}

          <Button
            type="button"
            variant="primary"
            fullWidth
            data-testid="waiter-mobile-confirm-payment-btn"
            disabled={!canConfirm || isSubmitting}
            isLoading={isSubmitting}
            onClick={onConfirm}
            leftIcon={<Check size={16} aria-hidden="true" />}
            className={`!min-h-[48px] !h-auto !py-2.5 !px-3.5 !rounded-[12px] !text-[#FFFDF9] !text-sm !font-extrabold !whitespace-normal !text-center !leading-snug ${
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
        </div>
      </footer>
      )}
    </section>
  );
}

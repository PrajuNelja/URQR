import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Banknote,
  Check,
  ChevronDown,
  CreditCard,
  ReceiptText,
  Smartphone,
} from "lucide-react";

import { Button } from "../../../components/Buttons/Button";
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
import { WaiterTabletDrawerCloseButton } from "./WaiterTabletDrawerCloseButton";

export interface WaiterTabletPaymentPanelProps {
  tableCode: string;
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
  onBack: () => void;
  onConfirm: () => void;
}

export function WaiterTabletPaymentPanel({
  tableCode,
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
  onBack,
  onConfirm,
}: WaiterTabletPaymentPanelProps) {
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
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const combinedBillItems = paymentOrders.flatMap((order) =>
    order.items.map((item, idx) => {
      const preTaxAmount = Math.max(
        0,
        Number(
          (
            item.lineTotal -
            item.cgst -
            item.sgst -
            item.vat +
            item.discount
          ).toFixed(2),
        ),
      );
      return {
        key: `${order.id}-${item.id ?? item.menuItemId ?? idx}`,
        orderNumber: order.orderNumber,
        name: item.name,
        quantity: item.quantity,
        preTaxAmount,
      };
    }),
  );

  return (
    <div
      role="region"
      aria-label="Payment settlement"
      data-testid="waiter-payment-modal"
      className={`flex flex-col overflow-hidden rounded-2xl shadow-xs ${WAITER_THEME.surfaceCard}`}
    >
      <header className="shrink-0 px-5 py-4 bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Add Items</span>
          </button>
          <div className="min-w-0">
            <h3 className={WAITER_TYPOGRAPHY.pageTitle}>
              Payment
            </h3>
            <p className={`${WAITER_TYPOGRAPHY.monoLabel} truncate`}>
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

      <div className="space-y-[16px] p-5">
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
            className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl border border-[#DFCBB3] bg-[#FAF3E6] dark:border-[#43352A] dark:bg-[#2E241C] px-3.5 py-2 text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]"
          >
            <span>Single Chair Bill ({paymentOrders.length} orders combined)</span>
            <span className="min-w-0 font-mono text-[11px] text-[#78695B] dark:text-[#BFAEA0] truncate">
              {paymentOrders.map((o) => `#${o.orderNumber}`).join(", ")}
            </span>
          </div>
        )}

        {combinedBillItems.length > 0 && (
          <div
            data-testid="waiter-payment-bill-breakdown"
            className="rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6]/70 dark:bg-[#2E241C] px-3.5 py-2.5"
          >
            <button
              type="button"
              onClick={() => setBreakdownOpen((prev) => !prev)}
              aria-expanded={breakdownOpen}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                <ReceiptText size={14} className="text-[#8A5634]" aria-hidden="true" />
                Bill &amp; Tax Breakdown ({combinedBillItems.length} item line
                {combinedBillItems.length === 1 ? "" : "s"})
              </span>
              <ChevronDown
                size={15}
                className={`text-[#78695B] transition-transform ${
                  breakdownOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>
            {breakdownOpen && (
              <div className="mt-2.5 pt-2.5 border-t border-dashed border-[#DFCBB3] dark:border-[#43352A] space-y-1.5 text-xs">
                {combinedBillItems.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-2 text-[#2B1F17] dark:text-[#F5EEE0]"
                  >
                    <span className="min-w-0 truncate font-semibold">
                      {entry.quantity}× {entry.name}
                      {paymentOrders.length > 1 ? (
                        <span className="ml-1.5 text-[10px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
                          #{entry.orderNumber}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 font-mono font-bold tabular-nums">
                      {formatInr(entry.preTaxAmount)}
                    </span>
                  </div>
                ))}
                <div className="pt-2 mt-1 border-t border-[#E6DEC8] dark:border-[#43352A] flex flex-wrap justify-between gap-2 text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0]">
                  <span>Subtotal {formatInr(paymentSubtotal)}</span>
                  {paymentDiscountTotal > 0 && (
                    <span>Disc −{formatInr(paymentDiscountTotal)}</span>
                  )}
                  <span>Taxes {formatInr(paymentTaxTotal)}</span>
                  {paymentPaidTotal > 0 && (
                    <span>Paid −{formatInr(paymentPaidTotal)}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {requestedCallMeta && (
          <div
            data-testid="waiter-customer-mode-banner"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${requestedCallMeta.innerBoxClass} ${requestedCallMeta.titleTextClass}`}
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
                className={`py-3 rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                  active
                    ? "border-2 border-[#8A5634] bg-[#F5ECE4] dark:bg-[#382A20] text-[#8A5634] dark:text-[#F5EEE0]"
                    : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] text-[#2B1F17] dark:text-[#E6D8C8]"
                }`}
              >
                <Icon size={18} className="w-[18px] h-[18px]" aria-hidden="true" />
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
            <input
              type="text"
              value={paymentRef}
              onChange={(e) => onPaymentRefChange(e.target.value)}
              placeholder="e.g. 418293012931"
              aria-label="UPI reference number"
              className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
            />
          </div>
        )}

        {paymentMode === "CASH" && (
          <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3">
            <div>
              <label
                htmlFor="waiter-cash-tendered"
                className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] block mb-1"
              >
                Cash Tendered (₹)
              </label>
              <input
                id="waiter-cash-tendered"
                type="number"
                min="0"
                step="1"
                value={cashTendered}
                onChange={(e) => onCashTenderedChange(e.target.value)}
                placeholder={String(Math.ceil(paymentTotal))}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-sm font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
              />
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
      </div>

      <footer className="shrink-0 space-y-3 border-t border-[#E6DEC8] bg-[#FAF3E6] px-5 py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
        {paymentError && (
          <p
            role="alert"
            data-testid="waiter-payment-error"
            className="rounded-xl bg-[#FEF6E7] border border-[#F3D9A4] px-3 py-2 text-xs font-semibold text-[#92400E]"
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
          leftIcon={<Check size={16} className="w-[16px] h-[16px]" aria-hidden="true" />}
          className={`!min-h-[48px] !rounded-2xl !text-[#FFFDF9] !text-sm !font-extrabold ${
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
    </div>
  );
}

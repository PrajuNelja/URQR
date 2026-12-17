import {
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  QrCode,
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
import { WaiterTabletDrawerCloseButton } from "./WaiterTabletDrawerCloseButton";

export interface WaiterTabletPaymentPanelProps {
  tableCode: string;
  paymentOrders: OrderView[];
  paymentTotal: number;
  paymentSubtotal: number;
  paymentTaxTotal: number;
  hasOutstandingOrders: boolean;
  isCustomerCashRequested?: boolean;
  paymentMode: PaymentSettlementMode;
  onPaymentModeChange: (mode: PaymentSettlementMode) => void;
  paymentRef: string;
  onPaymentRefChange: (val: string) => void;
  cashTendered: string;
  onCashTenderedChange: (val: string) => void;
  cashShort: number;
  cashChange: number;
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
  paymentTaxTotal,
  hasOutstandingOrders,
  isCustomerCashRequested = false,
  paymentMode,
  onPaymentModeChange,
  paymentRef,
  onPaymentRefChange,
  cashTendered,
  onCashTenderedChange,
  cashShort,
  cashChange,
  paymentError,
  isSubmitting,
  canConfirm,
  onBack,
  onConfirm,
}: WaiterTabletPaymentPanelProps) {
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
              {paymentOrders.map((order) => `#${order.orderNumber}`).join(", ")}
            </p>
          </div>
        </div>
        <WaiterTabletDrawerCloseButton
          onClick={onBack}
          ariaLabel="Close payment settlement modal"
        />
      </header>

      <div className="space-y-[16px] p-5">
        <div className={`p-[16px] flex items-center justify-between gap-3 ${WAITER_THEME.summaryDarkBox}`}>
          <div>
            <span className="text-xs text-[#D7CBB5]">Total Payable</span>
            <div className="text-2xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
              {formatInr(paymentTotal)}
            </div>
          </div>
          {hasOutstandingOrders && (
            <div className="text-right text-[11px] font-mono text-[#D7CBB5] tabular-nums">
              <p>Sub {formatInr(paymentSubtotal)}</p>
              <p>Tax {formatInr(paymentTaxTotal)}</p>
            </div>
          )}
        </div>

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
            <div className="w-[96px] h-[96px] mx-auto bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] flex flex-col items-center justify-center gap-1 text-[#8A5634]">
              <QrCode size={42} className="w-[42px] h-[42px]" aria-hidden="true" />
              <span className="text-[10px] font-mono font-bold">
                {formatInr(paymentTotal)}
              </span>
            </div>
            <input
              type="text"
              value={paymentRef}
              onChange={(e) => onPaymentRefChange(e.target.value)}
              placeholder="UTR / Reference # (optional)"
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
                    ? "text-[#C53939]"
                    : "text-[#2A7B46]"
                }`}
              >
                {formatInr(cashTendered && cashShort > 0 ? cashShort : cashChange)}
              </span>
            </div>
          </div>
        )}

        {paymentMode === "CARD" && (
          <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
            <CreditCard
              size={28}
              className="w-[28px] h-[28px] mx-auto text-[#8A5634]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={paymentRef}
              onChange={(e) => onPaymentRefChange(e.target.value)}
              placeholder="Approval / Auth Code (optional)"
              aria-label="Card authorization code"
              className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
            />
          </div>
        )}
      </div>

      <footer className="shrink-0 space-y-3 border-t border-[#E6DEC8] bg-[#FAF3E6] px-5 py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
        {paymentError && (
          <p
            role="alert"
            data-testid="waiter-payment-error"
            className="rounded-xl bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-2 text-xs font-semibold text-[#C53939]"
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
            isCustomerCashRequested && paymentMode === "CASH"
              ? "!bg-[#D97706] hover:!bg-[#B45309] !border-[#D97706]"
              : "!bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46]"
          }`}
        >
          {isSubmitting
            ? "Processing Payment..."
            : isCustomerCashRequested && paymentMode === "CASH"
              ? `Confirm Cash Received (${formatInr(paymentTotal)})`
              : `Complete Payment (${formatInr(paymentTotal)})`}
        </Button>
      </footer>
    </div>
  );
}

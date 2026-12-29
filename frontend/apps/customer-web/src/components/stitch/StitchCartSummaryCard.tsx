import { useState } from "react";
import { type PublicCouponSummary } from "@urqr/types";
import { Clock, ReceiptText, Tag, X } from "lucide-react";
import { formatGstRateLabel, formatINR } from "../../lib/money";

export interface StitchCartSummaryCardProps {
  subtotalPaise: number;
  grossSubtotalPaise?: number;
  promoDiscountPaise?: number;
  couponDiscountPaise?: number;
  appliedCoupon?: PublicCouponSummary | null;
  availableCoupons?: PublicCouponSummary[];
  couponEnabled?: boolean;
  onApplyCoupon?: (code: string) => string | null;
  onRemoveCoupon?: () => void;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  previousOrdersTotalPaise?: number;
  previousOrderCount?: number;
  estimatedWaitLabel?: string | null;
}

/**
 * Clear Bill Summary card showing Item Subtotal + Offers/Coupons + CGST + SGST = Total Payable
 * without redundant tax rows or ambiguous combined totals.
 */
export function StitchCartSummaryCard({
  subtotalPaise,
  grossSubtotalPaise,
  promoDiscountPaise = 0,
  couponDiscountPaise = 0,
  appliedCoupon = null,
  availableCoupons = [],
  couponEnabled = false,
  onApplyCoupon,
  onRemoveCoupon,
  cgstPaise,
  sgstPaise,
  taxPaise,
  totalPaise,
  previousOrdersTotalPaise = 0,
  previousOrderCount = 0,
  estimatedWaitLabel,
}: StitchCartSummaryCardProps) {
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const otherTaxPaise = Math.max(0, taxPaise - cgstPaise - sgstPaise);
  const hasPreviousOrders =
    previousOrderCount > 0 && previousOrdersTotalPaise > 0;
  const combinedTotalPayablePaise =
    totalPaise + (hasPreviousOrders ? previousOrdersTotalPaise : 0);
  const showGross =
    grossSubtotalPaise !== undefined &&
    (promoDiscountPaise > 0 || couponDiscountPaise > 0);
  const showCouponBox =
    couponEnabled &&
    Boolean(onApplyCoupon) &&
    (availableCoupons.length > 0 || appliedCoupon !== null);

  const tryApplyCode = (rawCode: string) => {
    if (!onApplyCoupon) return;
    const err = onApplyCoupon(rawCode);
    setCouponError(err);
    if (!err) {
      setCouponInput("");
    }
  };

  return (
    <section
      aria-label="Bill summary"
      className="flex flex-col gap-2 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ReceiptText className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
          <h2 className="font-[var(--urqr-font-display)] text-[13px] font-bold text-[var(--urqr-text)]">
            {hasPreviousOrders ? "Complete Chair Bill" : "Bill Summary"}
          </h2>
        </div>
      </div>

      {showCouponBox ? (
        <div className="flex flex-col gap-2 rounded-[12px] border border-[#E7D8C5] bg-[#FAF4EB] p-2.5">
          {appliedCoupon ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-[#47733B]">
                <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Coupon {appliedCoupon.code} applied (
                  {couponDiscountPaise > 0
                    ? `−${formatINR(couponDiscountPaise)}`
                    : "Not applicable to combo/offer items"}
                  )
                </span>
              </div>
              {onRemoveCoupon ? (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveCoupon();
                    setCouponError(null);
                  }}
                  aria-label="Remove coupon"
                  className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-[#78695B] hover:text-[#2B1F17]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponError) setCouponError(null);
                  }}
                  placeholder="Enter promo code"
                  aria-label="Promo coupon code"
                  className="min-w-0 flex-1 rounded-lg border border-[#DCCBB6] bg-white px-2.5 py-1.5 text-[12px] font-semibold uppercase text-[var(--urqr-text)] placeholder:normal-case placeholder:font-normal placeholder:text-[#9A8C80]"
                />
                <button
                  type="button"
                  onClick={() => tryApplyCode(couponInput)}
                  disabled={!couponInput.trim()}
                  className="shrink-0 cursor-pointer rounded-lg bg-[#87451F] px-3 py-1.5 text-[11.5px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Apply
                </button>
              </div>
              {availableCoupons.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {availableCoupons.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => tryApplyCode(c.code)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFCBB3] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#6E3616] hover:bg-[#F5E8D5]"
                    >
                      <Tag className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                      <span>
                        {c.code} (
                        {c.discountType === "PERCENT"
                          ? `${c.discountValue}% off`
                          : `₹${c.discountValue} off`}
                        {c.minSpendPaise > 0
                          ? ` · min ${formatINR(c.minSpendPaise)}`
                          : ""}
                        )
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          )}
          {couponError ? (
            <p className="text-[11px] font-semibold text-[var(--urqr-error)]">
              {couponError}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5 pt-1 text-[12px]">
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{hasPreviousOrders ? "New Items Subtotal" : "Item Subtotal"}</span>
          <span
            data-testid="cart-subtotal"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(showGross ? grossSubtotalPaise! : subtotalPaise)}
          </span>
        </div>
        {promoDiscountPaise > 0 ? (
          <div className="flex items-center justify-between text-[#47733B]">
            <span>Happy Hour / Combo Savings</span>
            <span
              data-testid="cart-promo-discount"
              className="font-[var(--urqr-font-mono)] font-semibold tabular-nums"
            >
              −{formatINR(promoDiscountPaise)}
            </span>
          </div>
        ) : null}
        {couponDiscountPaise > 0 ? (
          <div className="flex items-center justify-between text-[#47733B]">
            <span>Coupon ({appliedCoupon?.code})</span>
            <span
              data-testid="cart-coupon-discount"
              className="font-[var(--urqr-font-mono)] font-semibold tabular-nums"
            >
              −{formatINR(couponDiscountPaise)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{formatGstRateLabel("CGST", cgstPaise, subtotalPaise)}</span>
          <span
            data-testid="cart-cgst"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(cgstPaise)}
          </span>
        </div>
        <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
          <span>{formatGstRateLabel("SGST", sgstPaise, subtotalPaise)}</span>
          <span
            data-testid="cart-sgst"
            className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]"
          >
            {formatINR(sgstPaise)}
          </span>
        </div>
        {otherTaxPaise > 0 ? (
          <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
            <span>Other Tax / VAT</span>
            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
              {formatINR(otherTaxPaise)}
            </span>
          </div>
        ) : null}

        {hasPreviousOrders ? (
          <>
            <div className="flex items-center justify-between border-t border-dashed border-[var(--urqr-border)] pt-1.5 text-[var(--urqr-text-muted)]">
              <span>New Items Total</span>
              <span className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]">
                {formatINR(totalPaise)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--urqr-text-muted)]">
              <span>
                Already in Kitchen ({previousOrderCount}{" "}
                {previousOrderCount === 1 ? "order" : "orders"})
              </span>
              <span
                data-testid="cart-previous-orders-total"
                className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]"
              >
                {formatINR(previousOrdersTotalPaise)}
              </span>
            </div>
          </>
        ) : null}
      </div>

      <div className="my-0.5 border-t border-dashed border-[var(--urqr-border)]" />

      {estimatedWaitLabel ? (
        <div
          data-testid="cart-eta-row"
          className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-1.5 text-[12px]"
        >
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--urqr-text-muted)]">
            <Clock className="h-3.5 w-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
            <span>Est. Kitchen Prep</span>
          </span>
          <span className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]">
            {estimatedWaitLabel}
          </span>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--urqr-success-border)]/80 bg-[var(--urqr-success-bg)]/65 px-3 py-2">
        <span className="font-[var(--urqr-font-display)] text-[14px] font-bold text-[var(--urqr-text)]">
          Total Payable
        </span>
        <span
          data-testid="cart-total"
          className="font-[var(--urqr-font-mono)] text-[16px] font-bold tabular-nums text-[var(--urqr-primary-active)]"
        >
          {formatINR(combinedTotalPayablePaise)}
        </span>
      </div>
    </section>
  );
}

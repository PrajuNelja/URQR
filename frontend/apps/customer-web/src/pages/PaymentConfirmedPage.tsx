import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { BadgeCheck, Clock, ReceiptText, Star, UtensilsCrossed } from "lucide-react";
import { OrderTrackingSkeleton } from "../components/CustomerStates";
import { PaymentCelebrationHero } from "../components/PaymentCelebrationHero";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import {
  fetchPublicOrder,
  isCustomerApiError,
  submitOrderFeedback,
  type PublicOrderTrackingExtended,
} from "../lib/customerApi";
import { formatINR, isOrderSettledPaid } from "../lib/money";
import { subscribeToPublicOrder } from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

export interface PaymentConfirmedPageProps {
  orderId: string;
  searchToken?: string;
}

const FEEDBACK_CHIPS = ["Great Food", "Quick Service", "Warm Ambiance"] as const;

const RATING_CAPTIONS: Record<number, string> = {
  1: "Rated 1/5 · Sorry it fell short",
  2: "Rated 2/5 · Room to improve",
  3: "Rated 3/5 · Good overall",
  4: "Rated 4/5 · Really enjoyed it",
  5: "Rated 5/5 · Loved the experience!",
};

export function PaymentConfirmedPage({
  orderId,
  searchToken,
}: PaymentConfirmedPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const qrToken = useSessionStore((state) => state.qrToken);
  const storedHotelName = useSessionStore((state) => state.hotelName);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const settledBillBatches = useSessionStore(
    (state) => state.settledBillBatches,
  );
  const pendingBillBatches = useSessionStore(
    (state) => state.pendingBillBatches,
  );
  const getTrackingTokenForOrder = useSessionStore(
    (state) => state.getTrackingTokenForOrder,
  );
  const storedToken = getTrackingTokenForOrder(orderId);
  const setExperienceFeedback = useSessionStore(
    (state) => state.setExperienceFeedback,
  );
  const setOrderFeedback = useSessionStore(
    (state) => state.setOrderFeedback,
  );
  const storedOrderFeedback = useSessionStore(
    (state) => state.orderFeedbacks[orderId] ?? null,
  );
  const markOrderSettled = useSessionStore((state) => state.markOrderSettled);

  const trackingToken = searchToken ?? storedToken ?? "";
  const feedbackSeqRef = useRef(0);
  const [localFeedback, setLocalFeedback] = useState<{
    orderId: string;
    stars: number;
    tags: string[];
    saved: boolean;
  } | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const { data: order, isLoading } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: (query) => {
      const data = query.state.data;
      return isOrderSettledPaid(data) && Boolean(data?.paymentMethod || data?.paymentMode)
        ? false
        : 2500;
    },
  });

  const batchSiblingIds = useMemo(() => {
    const raw =
      settledBillBatches[orderId] ?? pendingBillBatches[orderId] ?? [];
    return raw.filter((id) => id && id !== orderId);
  }, [orderId, pendingBillBatches, settledBillBatches]);

  const siblingResults = useQueries({
    queries: batchSiblingIds.map((sibId) => {
      const sibToken = getTrackingTokenForOrder(sibId) ?? "";
      return {
        queryKey: customerQueryKeys.order(sibId, sibToken),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          fetchPublicOrder(sibId, sibToken, signal),
        enabled: Boolean(sibId && sibToken),
        staleTime: 0,
        refetchOnMount: "always" as const,
        refetchInterval: (query: { state: { data?: PublicOrderTrackingExtended } }) => {
          const sib = query.state.data;
          return isOrderSettledPaid(sib) &&
            Boolean(sib?.paymentMethod || sib?.paymentMode)
            ? false
            : 2500;
        },
      };
    }),
  });

  const isBatchLoading =
    isLoading ||
    (batchSiblingIds.length > 0 && siblingResults.some((result) => result.isLoading));

  const combinedSettledOrders = useMemo(() => {
    if (!order) return [];
    const seen = new Set<string>([order.orderId]);
    const list: PublicOrderTrackingExtended[] = [order];
    for (const res of siblingResults) {
      const sib = res.data;
      if (sib && !seen.has(sib.orderId) && sib.kitchenStatus !== "CANCELLED") {
        seen.add(sib.orderId);
        list.push(sib);
      }
    }
    return list;
  }, [order, siblingResults]);

  useEffect(() => {
    if (!orderId || !trackingToken) return;
    const unsubscribe = subscribeToPublicOrder({
      orderId,
      trackingToken,
      onStatusChange: (event) => {
        queryClient.setQueryData<PublicOrderTrackingExtended>(
          customerQueryKeys.order(orderId, trackingToken),
          (prev) =>
            prev
              ? {
                  ...prev,
                  ...(event.kitchenStatus ? { kitchenStatus: event.kitchenStatus } : {}),
                  ...(event.paymentStatus ? { paymentStatus: event.paymentStatus } : {}),
                  ...(event.paymentMode ? { paymentMode: event.paymentMode, paymentMethod: event.paymentMode } : {}),
                  ...(event.receiptNumber ? { receiptNumber: event.receiptNumber } : {}),
                  ...(event.settledBy ? { settledBy: event.settledBy } : {}),
                  updatedAt: event.updatedAt ?? prev.updatedAt,
                }
              : prev,
        );
        if (event.paymentStatus?.toUpperCase() === "PAID") {
          void queryClient.invalidateQueries({
            queryKey: customerQueryKeys.order(orderId, trackingToken),
          });
        }
      },
    });
    return () => {
      unsubscribe();
    };
  }, [orderId, queryClient, trackingToken]);

  const isPaid =
    isOrderSettledPaid(order) || settledOrderIds.includes(orderId);

  useEffect(() => {
    if (orderId && isOrderSettledPaid(order)) {
      markOrderSettled(orderId);
    }
  }, [markOrderSettled, order, orderId]);

  const activeLocalFeedback =
    localFeedback && localFeedback.orderId === orderId ? localFeedback : null;
  const stars =
    activeLocalFeedback?.stars ??
    order?.feedbackRating ??
    storedOrderFeedback?.rating ??
    0;
  const selectedTags =
    activeLocalFeedback?.tags ??
    (order?.feedbackRating
      ? (order.feedbackTags ?? [])
      : (storedOrderFeedback?.tags ?? []));
  const feedbackSaved =
    activeLocalFeedback?.saved ??
    Boolean(order?.feedbackRating || storedOrderFeedback?.rating);

  const feedbackMutation = useMutation({
    mutationFn: (payload: { rating: number; tags: string[]; seq: number }) =>
      submitOrderFeedback(orderId, trackingToken, {
        rating: payload.rating,
        tags: payload.tags,
      }),
    onSuccess: (_res, variables) => {
      setOrderFeedback(orderId, variables.rating, variables.tags);
      queryClient.setQueryData<PublicOrderTrackingExtended>(
        customerQueryKeys.order(orderId, trackingToken),
        (prev) =>
          prev
            ? {
                ...prev,
                feedbackRating: variables.rating,
                feedbackTags: variables.tags,
              }
            : prev,
      );
      if (variables.seq !== feedbackSeqRef.current) {
        return;
      }
      setFeedbackError(null);
      setLocalFeedback({
        orderId,
        stars: variables.rating,
        tags: variables.tags,
        saved: true,
      });
    },
    onError: (err, variables) => {
      if (variables.seq !== feedbackSeqRef.current) {
        return;
      }
      setLocalFeedback((prev) =>
        prev && prev.orderId === orderId ? { ...prev, saved: false } : prev,
      );
      setFeedbackError(
        isCustomerApiError(err)
          ? err.message
          : "Could not save rating right now. You can still view your receipt.",
      );
    },
  });

  const displayHotelName = order?.hotelName || storedHotelName || "Grand Horizon";
  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    chairCode: order?.chairCode,
    tableLabel: order?.tableLabel,
  });
  const combinedTotalPaise =
    combinedSettledOrders.length > 0
      ? combinedSettledOrders.reduce((sum, entry) => sum + entry.totalPaise, 0)
      : (order?.totalPaise ?? 0);
  const combinedPaidPaise =
    combinedSettledOrders.length > 0
      ? combinedSettledOrders.reduce(
          (sum, entry) =>
            sum +
            (isOrderSettledPaid(entry) || settledOrderIds.includes(entry.orderId)
              ? entry.totalPaise
              : (entry.paidPaise ?? 0)),
          0,
        )
      : isPaid
        ? (order?.totalPaise ?? 0)
        : (order?.paidPaise ?? 0);
  const combinedBalanceDuePaise = Math.max(0, combinedTotalPaise - combinedPaidPaise);
  const isAllOrdersCompletelyPaid =
    isPaid &&
    combinedBalanceDuePaise <= 0 &&
    !order?.paymentStatus?.toUpperCase().includes("PARTIAL") &&
    combinedSettledOrders.every(
      (entry) =>
        (isOrderSettledPaid(entry) || settledOrderIds.includes(entry.orderId)) &&
        (entry.balanceDuePaise ?? 0) <= 0,
    );
  const totalFormatted = order ? formatINR(combinedTotalPaise) : "₹0.00";
  const subtitleOrders =
    combinedSettledOrders.length > 1
      ? `${combinedSettledOrders.length} orders`
      : `#${order?.orderNumber ?? orderId}`;
  const serverModes = Array.from(
    new Set(
      [order, ...combinedSettledOrders]
        .map(
          (entry) =>
            entry?.paymentMethod?.trim() || entry?.paymentMode?.trim() || "",
        )
        .filter(Boolean)
        .map((m) => m.toUpperCase()),
    ),
  );
  const confirmedPaymentMethod =
    serverModes.length > 1 ? "MIXED" : serverModes[0] || "";
  const confirmedReceiptNumber =
    order?.receiptNumber?.trim() ||
    combinedSettledOrders
      .map((entry) => entry.receiptNumber?.trim())
      .find(Boolean) ||
    order?.orderNumber ||
    orderId;
  const settledByName =
    order?.settledBy?.trim() ||
    combinedSettledOrders
      .map((entry) => entry.settledBy?.trim())
      .find(Boolean) ||
    null;
  const confirmedSubtotalPaise =
    combinedSettledOrders.length > 0
      ? combinedSettledOrders.reduce((sum, entry) => sum + entry.subtotalPaise, 0)
      : (order?.subtotalPaise ?? 0);
  const confirmedDiscountPaise =
    combinedSettledOrders.length > 0
      ? combinedSettledOrders.reduce(
          (sum, entry) => sum + (entry.discountPaise ?? 0),
          0,
        )
      : (order?.discountPaise ?? 0);
  const confirmedTaxPaise =
    combinedSettledOrders.length > 0
      ? combinedSettledOrders.reduce((sum, entry) => sum + entry.taxPaise, 0)
      : (order?.taxPaise ?? 0);
  const formattedPaymentModeLabel =
    confirmedPaymentMethod === "CASH"
      ? "Cash"
      : confirmedPaymentMethod === "CARD"
        ? "Card"
        : confirmedPaymentMethod === "MIXED"
          ? "Mixed"
          : confirmedPaymentMethod || (isPaid ? "Confirmed" : "Awaiting Confirmation");

  const persistFeedback = (ratingValue: number | null, tags: string[]) => {
    if (!ratingValue || ratingValue < 1 || !orderId || !trackingToken) {
      return;
    }
    const seq = ++feedbackSeqRef.current;
    setFeedbackError(null);
    feedbackMutation.mutate({ rating: ratingValue, tags, seq });
  };

  const handleStarSelect = (val: number) => {
    setLocalFeedback({
      orderId,
      stars: val,
      tags: selectedTags,
      saved: false,
    });
    setExperienceFeedback(val, selectedTags);
    persistFeedback(val, selectedTags);
  };

  const toggleChip = (chip: string) => {
    const next = selectedTags.includes(chip)
      ? selectedTags.filter((t) => t !== chip)
      : [...selectedTags, chip];
    setLocalFeedback({
      orderId,
      stars,
      tags: next,
      saved: stars > 0 ? false : feedbackSaved,
    });
    if (stars > 0) {
      persistFeedback(stars, next);
    }
  };

  return (
    <StitchCheckoutShell
      title={displayHotelName}
      subtitle={`${displayTable} · ${subtitleOrders}`}
      headerRight={
        isPaid ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--urqr-success-bg)] px-2.5 py-1 text-[var(--urqr-on-success-container)]">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="text-[12px] font-medium leading-none">Paid</span>
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)] px-2.5 py-1 text-[var(--urqr-primary-active)]">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="text-[12px] font-medium leading-none">
              {formattedPaymentModeLabel === "Awaiting Confirmation"
                ? "Pending"
                : formattedPaymentModeLabel}
            </span>
          </span>
        )
      }
      footer={
        <div className="flex items-center gap-2">
          {isAllOrdersCompletelyPaid ? (
            <Link
              to="/order/$orderId/receipt"
              params={{ orderId }}
              search={trackingToken ? { token: trackingToken } : {}}
              data-testid="view-receipt-btn"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[13px] font-semibold leading-[20px] text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
            >
              <ReceiptText className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
              <span>View Receipt</span>
            </Link>
          ) : combinedBalanceDuePaise > 0 ? (
            <Link
              to="/order/$orderId/payment"
              params={{ orderId }}
              search={trackingToken ? { token: trackingToken, split: "1" } : { split: "1" }}
              data-testid="confirmed-pay-remaining-btn"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[#F59E0B] bg-[#FEF3C7] px-4 py-2.5 text-[13px] font-bold leading-[20px] text-[#78350F] transition-colors hover:bg-[#FDE68A]"
            >
              <span>Pay Remaining {formatINR(combinedBalanceDuePaise)}</span>
            </Link>
          ) : (
            <button
              type="button"
              disabled
              data-testid="view-receipt-btn"
              title="Bill unlocks once complete payment is settled"
              className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[13px] font-semibold leading-[20px] text-[var(--urqr-text-muted)] opacity-55"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>Bill Pending Payment</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (hotelCode === CHAIR_ROUTE_SENTINEL && tableCode) {
                void navigate({
                  to: "/c/$chairCode",
                  params: { chairCode: tableCode },
                  ...(qrToken ? { search: { t: qrToken } } : {}),
                });
              } else if (hotelCode && tableCode) {
                void navigate({
                  to: "/h/$hotelCode/t/$tableCode",
                  params: { hotelCode, tableCode },
                });
              }
            }}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[13px] font-semibold leading-[20px] text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
          >
            <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
            <span>Back to Menu</span>
          </button>
        </div>
      }
    >
      {isBatchLoading ? (
        <OrderTrackingSkeleton />
      ) : (
        <>
          <PaymentCelebrationHero
            totalFormatted={totalFormatted}
            isPendingCounter={!isPaid}
            paymentMethod={confirmedPaymentMethod}
            settledByName={settledByName}
          />

          <section
            aria-label="Payment reference"
            className="flex shrink-0 flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-3 text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="shrink-0 font-medium text-[var(--urqr-text-muted)]">
                {confirmedPaymentMethod === "UPI"
                  ? "UPI Transaction ID"
                  : confirmedPaymentMethod === "CARD"
                    ? "Card Reference ID"
                    : "Receipt Reference"}
              </span>
              <span
                data-testid="payment-reference-id"
                className="min-w-0 break-all text-right font-[var(--urqr-font-mono)] font-semibold text-[var(--urqr-text)]"
              >
                {confirmedReceiptNumber}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-dashed border-[var(--urqr-border)] pt-2">
              <span className="font-medium text-[var(--urqr-text-muted)]">
                Payment Mode
              </span>
              <span
                data-testid="confirmed-payment-mode"
                className="text-right font-semibold text-[var(--urqr-text)]"
              >
                {formattedPaymentModeLabel}
              </span>
            </div>
            {settledByName ? (
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-[var(--urqr-text-muted)]">
                  Settled By
                </span>
                <span className="text-right font-medium text-[var(--urqr-text)]">
                  {settledByName}
                </span>
              </div>
            ) : null}
            <div
              data-testid="confirmed-bill-summary"
              className="flex flex-col gap-1.5 border-t border-dashed border-[var(--urqr-border)] pt-2.5"
            >
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--urqr-text-muted)]">
                Bill Summary
              </span>
              <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 text-[12px]">
                <span className="text-[var(--urqr-text-muted)]">Item Subtotal</span>
                <span className="text-right font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                  {formatINR(confirmedSubtotalPaise)}
                </span>
                {confirmedDiscountPaise > 0 ? (
                  <>
                    <span className="text-[var(--urqr-text-muted)]">Discount</span>
                    <span className="text-right font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-primary-active)]">
                      −{formatINR(confirmedDiscountPaise)}
                    </span>
                  </>
                ) : null}
                <span className="text-[var(--urqr-text-muted)]">Taxes (GST)</span>
                <span className="text-right font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                  {formatINR(confirmedTaxPaise)}
                </span>
                <span className="border-t border-[var(--urqr-border)] pt-1.5 font-semibold text-[var(--urqr-text)]">
                  {isPaid ? "Total Paid" : "Total Payable"}
                </span>
                <span className="border-t border-[var(--urqr-border)] pt-1.5 text-right font-[var(--urqr-font-mono)] font-bold tabular-nums text-[var(--urqr-primary-active)]">
                  {totalFormatted}
                </span>
              </div>
            </div>
          </section>
        </>
      )}

      <section
        aria-label="Rate your experience"
        className="flex shrink-0 flex-col items-center gap-3 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4 text-center"
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[24px] text-[var(--urqr-text)]">
            Rate Your Experience
          </h2>
          <p
            className={`text-[12px] leading-[16px] ${
              stars > 0
                ? "font-medium text-[var(--urqr-primary)]"
                : "text-[var(--urqr-text-muted)]"
            }`}
          >
            {stars > 0
              ? RATING_CAPTIONS[stars]
              : "Tap a star to share how we did today"}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Star rating"
          className="flex items-center justify-center gap-2"
        >
          {[1, 2, 3, 4, 5].map((val) => {
            const active = val <= stars;
            return (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={stars === val}
                aria-label={`${val} star`}
                onClick={() => handleStarSelect(val)}
                className={`inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border transition-colors duration-100 ${
                  active
                    ? "border-[var(--urqr-secondary)] bg-[var(--urqr-secondary-bg)] text-[var(--urqr-secondary)]"
                    : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/60 text-[var(--urqr-text-muted)] hover:border-[var(--urqr-secondary)]"
                }`}
              >
                <Star
                  className="h-5 w-5"
                  fill={active ? "currentColor" : "none"}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {FEEDBACK_CHIPS.map((chip) => {
            const pressed = selectedTags.includes(chip);
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={pressed}
                onClick={() => toggleChip(chip)}
                className={`cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium leading-[16px] transition-colors duration-100 ${
                  pressed
                    ? "border-[var(--urqr-primary)] bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]"
                    : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-muted)] hover:bg-[var(--urqr-surface-container)]"
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>

        <div className="flex min-h-[28px] w-full items-center justify-center">
          {feedbackError ? (
            <div
              role="status"
              data-testid="feedback-retry-toast"
              className="flex w-full items-center justify-between gap-2 rounded-[12px] border border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-3 py-1.5 text-left text-[11px] text-[var(--urqr-warning)]"
            >
              <span>{feedbackError}</span>
              <button
                type="button"
                onClick={() => persistFeedback(stars, selectedTags)}
                className="shrink-0 font-semibold underline"
              >
                Retry
              </button>
            </div>
          ) : feedbackMutation.isPending ? (
            <p
              data-testid="feedback-saving-note"
              className="text-[11px] font-medium text-[var(--urqr-text-muted)]"
            >
              Saving feedback...
            </p>
          ) : feedbackSaved ? (
            <p
              data-testid="feedback-saved-note"
              className="text-[11px] font-medium text-[var(--urqr-on-success-container)]"
            >
              Feedback saved
            </p>
          ) : null}
        </div>
      </section>
    </StitchCheckoutShell>
  );
}

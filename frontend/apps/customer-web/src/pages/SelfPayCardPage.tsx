import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { CardDetailsForm } from "../components/CardDetailsForm";
import { ErrorRecoveryState, OrderTrackingSkeleton } from "../components/CustomerStates";
import { PaymentAlertDialog } from "../components/PaymentAlertDialog";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import { CardPaymentIcon, CashTenderIcon } from "../components/icons/UrqrCustomerIcons";
import {
  detectCardNetwork,
  extractCardDigits,
  validateCardFormFields,
  type SelfPayCardFormState,
} from "../lib/cardValidation";
import {
  applyDevPaymentOutcome,
  applySplitShareDevOutcome,
  cancelChairSplitShare,
  createChairSplitShare,
  createGroupedPublicPaymentIntent,
  createIdempotencyKey,
  createPublicPaymentIntent,
  fetchChairSplitState,
  fetchPublicOrder,
  isCustomerApiError,
} from "../lib/customerApi";
import { formatINR, isOrderSettledPaid } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import {
  classifyApiFailure,
  clearPaymentFailure,
  getDummyCardPreview,
  getSelfPayDraft,
  isSandboxPlaceholderUrl,
  saveDummyCardPreview,
  savePaymentFailure,
  saveSelfPayDraft,
  type DummyCardPreview,
  type PaymentFailureDetails,
  type SelfPayDraft,
} from "../lib/selfPayContext";
import { useSelfPayOrderState } from "../lib/useSelfPayOrderState";
import { requestWaiterCashFallback } from "../lib/waiterCashFallback";
import { CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

export interface SelfPayCardPageProps {
  orderId: string;
  searchToken?: string;
  searchIntentId?: string;
}

export function SelfPayCardPage({
  orderId,
  searchToken,
  searchIntentId,
}: SelfPayCardPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setPaymentSelection = useSessionStore((s) => s.setPaymentSelection);
  const recordSettledBillBatch = useSessionStore((s) => s.recordSettledBillBatch);
  const getPendingBillOrderIds = useSessionStore((s) => s.getPendingBillOrderIds);

  const {
    order,
    trackingToken,
    hotelCode,
    tableCode,
    qrToken,
    isLoading,
    isError,
    error,
    refetch,
    selectedPaymentOrders,
    selectedOrderIds,
    selectedTotalPaise,
    selectedOrderNumbersText,
    displayTable,
  } = useSelfPayOrderState(orderId, searchToken);

  const [localDraft, setLocalDraft] = useState<SelfPayDraft | null>(() =>
    getSelfPayDraft(orderId),
  );
  const [localCardPreview, setLocalCardPreview] = useState<DummyCardPreview | null>(
    () => getDummyCardPreview(orderId) ?? getSelfPayDraft(orderId)?.cardPreview ?? null,
  );
  const [inlineCardForm, setInlineCardForm] = useState<SelfPayCardFormState>({
    holderName: "",
    cardNumber: "",
    expiry: "",
    cvv: "",
  });
  const [cardValidationNudge, setCardValidationNudge] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [activeFailure, setActiveFailure] = useState<PaymentFailureDetails | null>(
    null,
  );
  const [alertDialogOpen, setAlertDialogOpen] = useState(false);
  const [waiterFallbackPending, setWaiterFallbackPending] = useState(false);
  const [splitCancelling, setSplitCancelling] = useState(false);
  const getChairSessionToken = useSessionStore((s) => s.getChairSessionToken);

  const autoInitRef = useRef<string | null>(null);
  const draft = localDraft?.orderId === orderId ? localDraft : getSelfPayDraft(orderId);
  const cardPreview =
    localCardPreview ?? draft?.cardPreview ?? getDummyCardPreview(orderId);

  const effectiveAmountPaise =
    draft && draft.amountPaise > 0
      ? draft.amountPaise
      : selectedTotalPaise > 0
        ? selectedTotalPaise
        : (order?.totalPaise ?? 0);

  const effectiveOrderIds =
    draft?.orderIds?.length
      ? draft.orderIds
      : selectedOrderIds.length > 0
        ? selectedOrderIds
        : [orderId];

  const isGrouped = Boolean(draft?.isGrouped || effectiveOrderIds.length > 1);
  const activeIntentId =
    draft?.intentId || searchIntentId || `PAY-CARD-${orderId.slice(-6).toUpperCase()}`;

  const ensureIntentMutation = useMutation({
    mutationFn: async (preview?: DummyCardPreview) => {
      const idemKey = createIdempotencyKey();
      if (selectedPaymentOrders.length > 1) {
        const groupRes = await createGroupedPublicPaymentIntent(
          selectedPaymentOrders.map((entry) => ({
            orderId: entry.order.orderId,
            trackingToken: entry.trackingToken,
          })),
          "CARD",
          idemKey,
        );
        return {
          orderId,
          intentId: groupRes.intentId,
          method: "CARD" as const,
          amountPaise: groupRes.amountPaise,
          currency: groupRes.currency,
          isGrouped: true,
          orderIds: groupRes.orderIds,
          orderNumbersText: selectedOrderNumbersText,
          hotelName: order?.hotelName || "Grand Horizon",
          displayTable,
          upiUri: null,
          paymentUrl: groupRes.paymentUrl ?? null,
          cardPreview: preview ?? cardPreview ?? undefined,
          createdAtIso: new Date().toISOString(),
        } satisfies SelfPayDraft;
      }

      const singleRes = await createPublicPaymentIntent(
        orderId,
        trackingToken,
        { method: "CARD" },
        idemKey,
      );
      return {
        orderId,
        intentId: singleRes.intentId,
        method: "CARD" as const,
        amountPaise: singleRes.amountPaise,
        currency: singleRes.currency,
        isGrouped: false,
        orderIds: [orderId],
        orderNumbersText: selectedOrderNumbersText,
        hotelName: order?.hotelName || "Grand Horizon",
        displayTable,
        upiUri: null,
        paymentUrl: singleRes.paymentUrl ?? null,
        cardPreview: preview ?? cardPreview ?? undefined,
        createdAtIso: new Date().toISOString(),
      } satisfies SelfPayDraft;
    },
    onSuccess: (createdDraft) => {
      saveSelfPayDraft(createdDraft);
      setLocalDraft(createdDraft);
      setPaymentSelection("CARD", "SELF_PAY");
    },
    onError: (err) => {
      const failure = classifyApiFailure(err, "CARD", effectiveAmountPaise, activeIntentId);
      savePaymentFailure(orderId, failure);
      setActiveFailure(failure);
      setAlertDialogOpen(true);
    },
  });

  useEffect(() => {
    if (!order || !trackingToken || draft || searchIntentId || !cardPreview) return;
    if (autoInitRef.current === orderId) return;
    autoInitRef.current = orderId;
    ensureIntentMutation.mutate(cardPreview);
  }, [
    cardPreview,
    draft,
    ensureIntentMutation,
    order,
    orderId,
    searchIntentId,
    trackingToken,
  ]);

  const confirmCardMutation = useMutation({
    mutationFn: async () => {
      if (draft?.isSplitShare && draft.chairCode) {
        return await applySplitShareDevOutcome({
          chairCode: draft.chairCode,
          intentId: activeIntentId,
          qrToken: draft.qrToken ?? qrToken,
          chairSessionToken: getChairSessionToken(draft.chairCode),
          splitJoinToken: draft.splitJoinToken,
          orderId,
          outcome: "CAPTURED",
        });
      }
      try {
        return await applyDevPaymentOutcome(
          orderId,
          trackingToken,
          activeIntentId,
          {
            outcome: "CAPTURED",
            method: "CARD",
            orderIds: effectiveOrderIds,
          },
        );
      } catch (err) {
        if (isCustomerApiError(err) && err.status === 404) {
          const latest = await fetchPublicOrder(orderId, trackingToken);
          if (isOrderSettledPaid(latest)) {
            return {
              intentId: activeIntentId,
              orderId,
              method: "CARD",
              amountPaise: effectiveAmountPaise,
              status: "CAPTURED",
            };
          }
          throw new Error(
            "Card gateway verification did not complete yet. Please complete verification or switch to Pay Cash to Waiter.",
            { cause: err },
          );
        }
        throw err;
      }
    },
    onSuccess: async () => {
      clearPaymentFailure(orderId);
      setPaymentSelection("CARD", "SELF_PAY");
      if (draft?.isSplitShare && draft.chairCode) {
        const chairSessionToken = getChairSessionToken(draft.chairCode);
        void queryClient.invalidateQueries({
          queryKey: customerQueryKeys.splitBill(draft.chairCode, orderId, draft.splitJoinToken),
        });
        let splitState: Awaited<ReturnType<typeof fetchChairSplitState>> | null = null;
        try {
          splitState = await fetchChairSplitState({
            chairCode: draft.chairCode,
            qrToken: draft.qrToken ?? qrToken,
            chairSessionToken,
            splitJoinToken: draft.splitJoinToken,
            orderId,
            trackingToken,
          });
        } catch {
          splitState = null;
        }
        const fullyPaid = Boolean(splitState && splitState.remainingDuePaise <= 0);
        if (!fullyPaid || !splitState) {
          navigateBackToSplit();
          return;
        }
        const resolvedToken =
          (!draft.splitJoinToken && trackingToken) ||
          splitState.settledTrackingToken ||
          splitState.orders[0]?.trackingToken ||
          trackingToken ||
          "";
        if (!resolvedToken) {
          navigateBackToSplit();
          return;
        }
        const chairQr = draft.qrToken ?? qrToken;
        if (chairQr) {
          useSessionStore.getState().setChairSession({
            chairCode: draft.chairCode,
            qrToken: chairQr,
          });
        }
        for (const round of splitState.orders) {
          const roundToken =
            round.trackingToken ||
            (round.orderId === orderId ? resolvedToken : null);
          if (roundToken) {
            useSessionStore.getState().setActiveOrder({
              orderId: round.orderId,
              orderNumber: round.orderNumber,
              trackingToken: roundToken,
              hotelCode: CHAIR_ROUTE_SENTINEL,
              tableCode: draft.chairCode,
              createdAt: new Date().toISOString(),
            });
          }
        }
        const batchIds = Array.from(
          new Set([
            orderId,
            ...splitState.orders.map((o) => o.orderId),
            ...effectiveOrderIds,
            ...getPendingBillOrderIds(orderId),
          ]),
        );
        recordSettledBillBatch(batchIds);
        void queryClient.invalidateQueries({
          queryKey: customerQueryKeys.order(orderId, resolvedToken),
        });
        void navigate({
          to: "/order/$orderId/confirmed",
          params: { orderId },
          search: { token: resolvedToken },
        });
        return;
      }
      const batchIds = Array.from(
        new Set([
          orderId,
          ...effectiveOrderIds,
          ...getPendingBillOrderIds(orderId),
        ]),
      );
      recordSettledBillBatch(batchIds);
      void queryClient.invalidateQueries({
        queryKey: customerQueryKeys.order(orderId, trackingToken),
      });
      void navigate({
        to: "/order/$orderId/confirmed",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
    },
    onError: (err) => {
      const failure = classifyApiFailure(err, "CARD", effectiveAmountPaise, activeIntentId);
      savePaymentFailure(orderId, failure);
      setActiveFailure(failure);
      setAlertDialogOpen(true);
    },
  });

  const handleSaveInlineCard = () => {
    const validationErr = validateCardFormFields(inlineCardForm);
    if (validationErr) {
      setCardValidationNudge(validationErr);
      return;
    }
    setCardValidationNudge(null);
    const digits = extractCardDigits(inlineCardForm.cardNumber, 16);
    const preview: DummyCardPreview = {
      holderName: inlineCardForm.holderName.trim(),
      maskedLast4: digits.slice(-4),
      brand: detectCardNetwork(inlineCardForm.cardNumber),
      expiry: inlineCardForm.expiry.trim(),
    };
    saveDummyCardPreview(orderId, preview);
    setLocalCardPreview(preview);
    if (!draft) {
      ensureIntentMutation.mutate(preview);
    }
  };

  const handleVerifyAndPayCard = () => {
    if (!cardPreview) {
      handleSaveInlineCard();
      return;
    }
    const digits = otpInput.replace(/\D/g, "");
    if (digits.length !== 6) {
      setOtpError("Please enter the 6-digit 3D Secure verification OTP.");
      return;
    }
    setOtpError(null);
    confirmCardMutation.mutate();
  };

  const navigateBackToSplit = () => {
    if (trackingToken && !draft?.splitJoinToken) {
      void navigate({
        to: "/order/$orderId/payment",
        params: { orderId },
        search: { token: trackingToken, split: "1" },
      });
      return;
    }
    if (draft?.chairCode) {
      void navigate({
        to: "/c/$chairCode/split",
        params: { chairCode: draft.chairCode },
        search: {
          ...(draft.qrToken ?? qrToken ? { t: (draft.qrToken ?? qrToken) as string } : {}),
          ...(draft.splitJoinToken ? { st: draft.splitJoinToken } : {}),
        },
      });
      return;
    }
    void navigate({
      to: "/order/$orderId/payment",
      params: { orderId },
      ...(trackingToken ? { search: { token: trackingToken, split: "1" } } : {}),
    });
  };

  const cancelCurrentSplitShare = async () => {
    if (!draft?.isSplitShare || !draft.chairCode || !activeIntentId) return;
    try {
      await cancelChairSplitShare({
        chairCode: draft.chairCode,
        qrToken: draft.qrToken ?? qrToken,
        chairSessionToken: draft.chairCode ? getChairSessionToken(draft.chairCode) : null,
        splitJoinToken: draft.splitJoinToken,
        orderId,
        trackingToken,
        intentId: activeIntentId,
      });
    } catch {
      // Ignore if share already released or expired
    }
    if (draft.chairCode) {
      void queryClient.invalidateQueries({
        queryKey: customerQueryKeys.splitBill(draft.chairCode, orderId, draft.splitJoinToken),
      });
    }
  };

  const handleBackToSplitAndCancel = async () => {
    setAlertDialogOpen(false);
    setActiveFailure(null);
    await cancelCurrentSplitShare();
    navigateBackToSplit();
  };

  const handleSwitchToWaiterCash = async () => {
    if (waiterFallbackPending) return;
    setWaiterFallbackPending(true);
    try {
      if (draft?.isSplitShare && draft.chairCode) {
        await cancelCurrentSplitShare();
        await createChairSplitShare({
          chairCode: draft.chairCode,
          qrToken: draft.qrToken ?? qrToken,
          chairSessionToken: getChairSessionToken(draft.chairCode),
          splitJoinToken: draft.splitJoinToken,
          orderId,
          trackingToken,
          idempotencyKey: createIdempotencyKey(),
          payload: {
            splitMode: draft.splitMode ?? "EQUAL",
            method: "CASH",
            totalShares: draft.totalShares,
            customAmountPaise: draft.splitMode === "CUSTOM" ? draft.amountPaise : undefined,
            loyaltyAppliedPaise: draft.loyaltyAppliedPaise,
            units: draft.splitUnits,
            acknowledgeHeldItems: true,
          },
        });
        void queryClient.invalidateQueries({
          queryKey: customerQueryKeys.splitBill(draft.chairCode, orderId, draft.splitJoinToken),
        });
        setAlertDialogOpen(false);
        navigateBackToSplit();
        return;
      }
      await requestWaiterCashFallback({
        orderId,
        trackingToken,
        intentId: activeIntentId,
        hotelCode,
        tableCode,
        chairCode: order?.chairCode,
        qrToken,
        orderNumbersText: selectedOrderNumbersText,
        totalPaise: effectiveAmountPaise,
        failureReasonText: activeFailure?.title ?? "Switched from Self Pay Card to Cash",
        orderIds: effectiveOrderIds,
      });
      setAlertDialogOpen(false);
      void navigate({
        to: "/order/$orderId/payment",
        params: { orderId },
        ...(trackingToken ? { search: { token: trackingToken } } : {}),
      });
    } catch (err) {
      setActiveFailure(
        classifyApiFailure(err, "CARD", effectiveAmountPaise, activeIntentId),
      );
      setAlertDialogOpen(true);
    } finally {
      setWaiterFallbackPending(false);
    }
  };

  const handleOpenFailedScreen = () => {
    if (activeFailure) {
      savePaymentFailure(orderId, activeFailure);
    }
    setAlertDialogOpen(false);
    void navigate({
      to: "/order/$orderId/payment/failed",
      params: { orderId },
      search: {
        ...(trackingToken ? { token: trackingToken } : {}),
        method: "CARD",
        ...(activeFailure ? { code: activeFailure.code } : {}),
      },
    });
  };

  const showHostedRedirectButton =
    Boolean(draft?.paymentUrl) && !isSandboxPlaceholderUrl(draft?.paymentUrl);

  return (
    <StitchCheckoutShell
      title="Card Self Pay"
      subtitle={`${displayTable} · ${selectedOrderNumbersText}`}
      backLabel={draft?.isSplitShare ? "Back to Split Bill" : "Back to Payment Options"}
      onBack={() => {
        if (draft?.isSplitShare) {
          navigateBackToSplit();
          return;
        }
        void navigate({
          to: "/order/$orderId/payment",
          params: { orderId },
          ...(trackingToken ? { search: { token: trackingToken } } : {}),
        });
      }}
      headerRight={
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-2.5 py-1">
          <Lock className="h-3 w-3 text-[var(--urqr-primary)]" aria-hidden="true" />
          <span className="text-[12px] font-medium leading-[16px] text-[var(--urqr-primary)]">
            Secure
          </span>
        </span>
      }
      footer={
        order || draft?.isSplitShare ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="verify-card-pay-btn"
              disabled={confirmCardMutation.isPending || ensureIntentMutation.isPending}
              onClick={handleVerifyAndPayCard}
              className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)] disabled:opacity-60"
            >
              {confirmCardMutation.isPending || ensureIntentMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {!cardPreview
                  ? "Continue to 3D Secure"
                  : confirmCardMutation.isPending
                    ? "Authorizing Card..."
                    : `Verify & Pay ${formatINR(effectiveAmountPaise)}`}
              </span>
            </button>
            <button
              type="button"
              data-testid="card-cash-waiter-fallback-btn"
              disabled={waiterFallbackPending || confirmCardMutation.isPending}
              onClick={() => void handleSwitchToWaiterCash()}
              className="flex min-h-[38px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#F3D9A4] bg-[#FEF6E7] px-4 py-2 text-xs font-semibold text-[#92400E] transition hover:bg-[#FDEBC8] disabled:opacity-60"
            >
              {waiterFallbackPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CashTenderIcon size={15} strokeWidth={1.7} />
              )}
              <span>Having trouble? Call Waiter &amp; Pay Cash</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {!trackingToken && !draft?.isSplitShare ? (
        <ErrorRecoveryState
          title="Payment session expired"
          message="Your tracking link is missing or expired. Please scan the chair QR again."
          onRetry={
            hotelCode === CHAIR_ROUTE_SENTINEL && tableCode
              ? () =>
                  void navigate({
                    to: "/c/$chairCode",
                    params: { chairCode: tableCode },
                    ...(qrToken ? { search: { t: qrToken } } : {}),
                  })
              : undefined
          }
        />
      ) : null}

      {trackingToken && isLoading ? <OrderTrackingSkeleton /> : null}

      {trackingToken && isError && !order ? (
        <ErrorRecoveryState
          title="Could not load Card checkout"
          message={
            isCustomerApiError(error)
              ? error.message
              : "Network error loading bill details."
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {order || draft?.isSplitShare ? (
        <div
          data-testid={
            isGrouped ? "group-payment-intent-panel" : "payment-intent-panel"
          }
          className="flex flex-col gap-3.5"
        >
          {!cardPreview ? (
            <CardDetailsForm
              value={inlineCardForm}
              onChange={setInlineCardForm}
              totalPaise={effectiveAmountPaise}
              validationMessage={cardValidationNudge}
              onClearValidation={() => setCardValidationNudge(null)}
              disabled={ensureIntentMutation.isPending}
            />
          ) : (
            <section
              data-testid="self-pay-card-details"
              className="flex flex-col gap-2.5 rounded-[14px] border border-[#DDD6FE] bg-white p-4 text-xs shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#DDD6FE] pb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <CardPaymentIcon size={18} strokeWidth={1.7} className="shrink-0 text-[#6D28D9]" />
                  <span className="font-semibold text-[#4C1D95]">
                    Card Checkout Amount
                  </span>
                </div>
                <strong className="font-[var(--urqr-font-mono)] text-sm font-extrabold tabular-nums text-[#5B21B6]">
                  {formatINR(effectiveAmountPaise)}
                </strong>
              </div>

              <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                <span className="shrink-0">Card</span>
                <span className="min-w-0 text-right font-mono font-bold text-[#4C1D95]">
                  {cardPreview.brand} · •••• {cardPreview.maskedLast4} (Exp {cardPreview.expiry})
                </span>
              </div>
              <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                <span className="shrink-0">Cardholder</span>
                <span className="min-w-0 break-words text-right font-semibold text-[var(--urqr-text)]">
                  {cardPreview.holderName}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                <span className="shrink-0">Merchant</span>
                <span className="min-w-0 break-words text-right font-semibold text-[var(--urqr-text)]">
                  {order?.hotelName || draft?.hotelName || "Grand Horizon"}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                <span className="shrink-0">Seat &amp; Orders</span>
                <span className="min-w-0 break-words text-right font-mono font-semibold text-[var(--urqr-text)]">
                  {displayTable} · {selectedOrderNumbersText}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                <span className="shrink-0">Intent Ref</span>
                <span className="min-w-0 break-all text-right font-mono font-medium text-[var(--urqr-text-secondary)]">
                  {activeIntentId}
                </span>
              </div>
            </section>
          )}

          {cardPreview ? (
            <section
              data-testid="card-3ds-otp-panel"
              className="flex flex-col gap-3 rounded-[14px] border border-[var(--urqr-success-border)] bg-[var(--urqr-surface)] p-4 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
                  <span className="font-bold text-[var(--urqr-text)]">
                    3D Secure OTP Verification
                  </span>
                </div>
                <span className="rounded-full bg-[var(--urqr-surface-alt)] px-2 py-0.5 text-[10px] font-bold text-[#5B21B6]">
                  3DS Verified
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="card-3ds-otp-input"
                  className="text-[11px] font-medium text-[var(--urqr-text-secondary)]"
                >
                  Enter the 6-digit OTP to authorize this card payment
                </label>
                <input
                  id="card-3ds-otp-input"
                  data-testid="card-3ds-otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => {
                    setOtpError(null);
                    setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6));
                  }}
                  placeholder="Enter 6-digit OTP"
                  className="h-10 w-full rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-mono text-sm font-bold tracking-[0.25em] text-[#2B1F17] focus:border-[#6D28D9] focus:outline-none"
                />
              </div>

              {otpError ? (
                <p
                  role="alert"
                  className="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] font-medium text-[#B91C1C]"
                >
                  {otpError}
                </p>
              ) : null}

              {showHostedRedirectButton && draft?.paymentUrl ? (
                <a
                  href={draft.paymentUrl}
                  data-testid="card-checkout-anchor"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full bg-[#6D28D9] px-4 py-2 text-xs font-semibold text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Card Gateway</span>
                </a>
              ) : null}

              {draft?.isSplitShare && draft.chairCode ? (
                <button
                  type="button"
                  data-testid="cancel-split-share-card-btn"
                  disabled={splitCancelling}
                  onClick={async () => {
                    setSplitCancelling(true);
                    try {
                      await cancelCurrentSplitShare();
                      navigateBackToSplit();
                    } finally {
                      setSplitCancelling(false);
                    }
                  }}
                  className="inline-flex min-h-[36px] w-full cursor-pointer items-center justify-center rounded-full border border-[#FCA5A5] bg-white px-4 py-1.5 text-xs font-semibold text-[#B91C1C]"
                >
                  {splitCancelling
                    ? "Releasing dishes…"
                    : `Cancel Share ${draft.shareIndex ?? ""}/${draft.totalShares ?? ""} & Release Dishes`}
                </button>
              ) : null}

              <button
                type="button"
                data-testid="check-payment-status-btn"
                onClick={() => void refetch()}
                className="inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-container)]"
              >
                <RefreshCw
                  className="h-3.5 w-3.5 text-[var(--urqr-primary)]"
                  aria-hidden="true"
                />
                <span>Check Payment Status</span>
              </button>
            </section>
          ) : null}
        </div>
      ) : null}

      <PaymentAlertDialog
        open={alertDialogOpen}
        failure={activeFailure}
        waiterFallbackPending={waiterFallbackPending}
        isSplitShare={Boolean(draft?.isSplitShare)}
        onClose={() => setAlertDialogOpen(false)}
        onRetry={() => {
          setAlertDialogOpen(false);
          setActiveFailure(null);
          confirmCardMutation.mutate();
        }}
        onBackToSplit={() => void handleBackToSplitAndCancel()}
        onSwitchMethod={
          draft?.isSplitShare
            ? undefined
            : () => {
                setAlertDialogOpen(false);
                setPaymentSelection("UPI", "SELF_PAY");
                void navigate({
                  to: "/order/$orderId/payment",
                  params: { orderId },
                  ...(trackingToken ? { search: { token: trackingToken } } : {}),
                });
              }
        }
        onSwitchToWaiterCash={() => void handleSwitchToWaiterCash()}
        onOpenFailedScreen={draft?.isSplitShare ? undefined : handleOpenFailedScreen}
      />
    </StitchCheckoutShell>
  );
}

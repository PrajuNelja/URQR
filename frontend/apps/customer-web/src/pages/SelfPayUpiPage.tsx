import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { ErrorRecoveryState, OrderTrackingSkeleton } from "../components/CustomerStates";
import { PaymentAlertDialog } from "../components/PaymentAlertDialog";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import { CashTenderIcon } from "../components/icons/UrqrCustomerIcons";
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
  getSelfPayDraft,
  isSandboxPlaceholderUrl,
  resolveScannableUpiUri,
  savePaymentFailure,
  saveSelfPayDraft,
  type PaymentFailureDetails,
  type SelfPayDraft,
} from "../lib/selfPayContext";
import { useSelfPayOrderState } from "../lib/useSelfPayOrderState";
import { requestWaiterCashFallback } from "../lib/waiterCashFallback";
import { CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

export interface SelfPayUpiPageProps {
  orderId: string;
  searchToken?: string;
  searchIntentId?: string;
}

interface UpiAppOption {
  id: "PHONEPE" | "GPAY" | "PAYTM" | "OTHER";
  label: string;
  schemePrefix: string;
  accentClass: string;
}

const UPI_APPS: UpiAppOption[] = [
  {
    id: "PHONEPE",
    label: "PhonePe",
    schemePrefix: "phonepe://pay?",
    accentClass: "border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#EDE9FE]",
  },
  {
    id: "GPAY",
    label: "Google Pay",
    schemePrefix: "tez://upi/pay?",
    accentClass: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]",
  },
  {
    id: "PAYTM",
    label: "Paytm",
    schemePrefix: "paytmmp://pay?",
    accentClass: "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1] hover:bg-[#E0F2FE]",
  },
  {
    id: "OTHER",
    label: "Any UPI App",
    schemePrefix: "upi://pay?",
    accentClass: "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text)] hover:bg-[var(--urqr-surface-container)]",
  },
];

function buildAppSpecificUpiHref(baseUpiUri: string, schemePrefix: string): string {
  const queryStart = baseUpiUri.indexOf("?");
  if (queryStart < 0) return baseUpiUri;
  return `${schemePrefix}${baseUpiUri.slice(queryStart + 1)}`;
}

export function SelfPayUpiPage({
  orderId,
  searchToken,
  searchIntentId,
}: SelfPayUpiPageProps) {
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
  const [selectedApp, setSelectedApp] = useState<UpiAppOption["id"] | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [activeFailure, setActiveFailure] = useState<PaymentFailureDetails | null>(
    null,
  );
  const [alertDialogOpen, setAlertDialogOpen] = useState(false);
  const [waiterFallbackPending, setWaiterFallbackPending] = useState(false);
  const [splitCancelling, setSplitCancelling] = useState(false);
  const getChairSessionToken = useSessionStore((s) => s.getChairSessionToken);

  const autoInitRef = useRef<string | null>(null);
  const draft = localDraft?.orderId === orderId ? localDraft : getSelfPayDraft(orderId);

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
    draft?.intentId || searchIntentId || `PAY-UPI-${orderId.slice(-6).toUpperCase()}`;

  const scannableUpiUri = resolveScannableUpiUri({
    rawUrl: draft?.upiUri,
    hotelName: order?.hotelName || draft?.hotelName || "Grand Horizon",
    amountPaise: effectiveAmountPaise,
    intentId: activeIntentId,
    orderNumbersText: selectedOrderNumbersText,
  });

  const ensureIntentMutation = useMutation({
    mutationFn: async () => {
      const idemKey = createIdempotencyKey();
      if (selectedPaymentOrders.length > 1) {
        const groupRes = await createGroupedPublicPaymentIntent(
          selectedPaymentOrders.map((entry) => ({
            orderId: entry.order.orderId,
            trackingToken: entry.trackingToken,
          })),
          "UPI",
          idemKey,
        );
        return {
          orderId,
          intentId: groupRes.intentId,
          method: "UPI" as const,
          amountPaise: groupRes.amountPaise,
          currency: groupRes.currency,
          isGrouped: true,
          orderIds: groupRes.orderIds,
          orderNumbersText: selectedOrderNumbersText,
          hotelName: order?.hotelName || "Grand Horizon",
          displayTable,
          upiUri: groupRes.upiUrl ?? null,
          paymentUrl: groupRes.paymentUrl ?? null,
          createdAtIso: new Date().toISOString(),
        } satisfies SelfPayDraft;
      }

      const singleRes = await createPublicPaymentIntent(
        orderId,
        trackingToken,
        { method: "UPI" },
        idemKey,
      );
      return {
        orderId,
        intentId: singleRes.intentId,
        method: "UPI" as const,
        amountPaise: singleRes.amountPaise,
        currency: singleRes.currency,
        isGrouped: false,
        orderIds: [orderId],
        orderNumbersText: selectedOrderNumbersText,
        hotelName: order?.hotelName || "Grand Horizon",
        displayTable,
        upiUri: singleRes.upiUri ?? singleRes.upiUrl ?? singleRes.paymentUrl ?? null,
        paymentUrl: singleRes.paymentUrl ?? null,
        createdAtIso: new Date().toISOString(),
      } satisfies SelfPayDraft;
    },
    onSuccess: (createdDraft) => {
      saveSelfPayDraft(createdDraft);
      setLocalDraft(createdDraft);
      setPaymentSelection("UPI", "SELF_PAY");
    },
    onError: (err) => {
      const failure = classifyApiFailure(err, "UPI", effectiveAmountPaise, activeIntentId);
      savePaymentFailure(orderId, failure);
      setActiveFailure(failure);
      setAlertDialogOpen(true);
    },
  });

  useEffect(() => {
    if (!order || !trackingToken || draft || searchIntentId) return;
    if (autoInitRef.current === orderId) return;
    autoInitRef.current = orderId;
    ensureIntentMutation.mutate();
  }, [draft, ensureIntentMutation, order, orderId, searchIntentId, trackingToken]);

  const confirmUpiPaymentMutation = useMutation({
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
            method: "UPI",
            orderIds: effectiveOrderIds,
          },
        );
      } catch (err) {
        // When running against prod (no dev-outcome endpoint), check live order status before failing
        if (isCustomerApiError(err) && err.status === 404) {
          const latest = await fetchPublicOrder(orderId, trackingToken);
          if (isOrderSettledPaid(latest)) {
            return {
              intentId: activeIntentId,
              orderId,
              method: "UPI",
              amountPaise: effectiveAmountPaise,
              status: "CAPTURED",
            };
          }
          throw new Error(
            "Payment confirmation has not arrived from your UPI app yet. Please finish payment in your UPI app or tap Check Payment Status.",
            { cause: err },
          );
        }
        throw err;
      }
    },
    onSuccess: async () => {
      clearPaymentFailure(orderId);
      setPaymentSelection("UPI", "SELF_PAY");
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
      const failure = classifyApiFailure(err, "UPI", effectiveAmountPaise, activeIntentId);
      savePaymentFailure(orderId, failure);
      setActiveFailure(failure);
      setAlertDialogOpen(true);
    },
  });

  const handleSelectUpiApp = (app: UpiAppOption) => {
    setSelectedApp(app.id);
    setAlertDialogOpen(false);
    setActiveFailure(null);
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
        failureReasonText: activeFailure?.title ?? "Switched from Self Pay UPI to Cash",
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
        classifyApiFailure(err, "UPI", effectiveAmountPaise, activeIntentId),
      );
      setAlertDialogOpen(true);
    } finally {
      setWaiterFallbackPending(false);
    }
  };

  const handleRetryFreshUpi = () => {
    setAlertDialogOpen(false);
    setActiveFailure(null);
    ensureIntentMutation.mutate();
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
        method: "UPI",
        ...(activeFailure ? { code: activeFailure.code } : {}),
      },
    });
  };

  const selectedAppMeta = UPI_APPS.find((a) => a.id === selectedApp) ?? null;
  const showHostedRedirectButton =
    Boolean(draft?.paymentUrl) && !isSandboxPlaceholderUrl(draft?.paymentUrl);

  return (
    <StitchCheckoutShell
      title="UPI Self Pay"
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
              data-testid="complete-upi-payment-btn"
              disabled={confirmUpiPaymentMutation.isPending || ensureIntentMutation.isPending}
              onClick={() => confirmUpiPaymentMutation.mutate()}
              className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)] disabled:opacity-60"
            >
              {confirmUpiPaymentMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {confirmUpiPaymentMutation.isPending
                  ? "Verifying Payment..."
                  : selectedAppMeta
                    ? `Complete ${selectedAppMeta.label} Payment (${formatINR(effectiveAmountPaise)})`
                    : `I've Paid via UPI (${formatINR(effectiveAmountPaise)})`}
              </span>
            </button>

            <button
              type="button"
              data-testid="upi-cash-waiter-fallback-btn"
              disabled={waiterFallbackPending || confirmUpiPaymentMutation.isPending}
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
          title="Could not load UPI checkout"
          message={
            isCustomerApiError(error)
              ? error.message
              : "Network error loading bill details. Retry or pay Cash to your waiter."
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
          {/* Scannable UPI QR Card */}
          <section
            data-testid="self-pay-upi-qr-card"
            className="flex flex-col items-center gap-3 rounded-[16px] border border-[var(--urqr-success-border)] bg-[var(--urqr-surface)] p-4 text-center shadow-xs"
          >
            <div className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--urqr-border)] pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-[var(--urqr-primary)]"
                  aria-hidden="true"
                />
                <span className="text-xs font-bold text-[var(--urqr-on-success-container)]">
                  {isGrouped
                    ? `Scan UPI QR · ${effectiveOrderIds.length} Orders Combined`
                    : "Scan UPI QR or Choose UPI App"}
                </span>
              </div>
              <span className="break-all rounded-full bg-[var(--urqr-surface-alt)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--urqr-primary-active)]">
                {activeIntentId}
              </span>
            </div>

            <div className="rounded-[14px] border border-[var(--urqr-border)] bg-white p-3 shadow-2xs">
              <QRCodeSVG
                value={scannableUpiUri}
                size={168}
                level="M"
                includeMargin
                role="img"
                aria-label={`UPI payment QR code for ${formatINR(effectiveAmountPaise)}`}
              />
            </div>

            <div className="space-y-1">
              <p className="font-[var(--urqr-font-mono)] text-lg font-extrabold tabular-nums text-[var(--urqr-primary-active)]">
                {formatINR(effectiveAmountPaise)}
              </p>
              <p className="text-[11.5px] leading-snug text-[var(--urqr-text-muted)]">
                {order?.hotelName || draft?.hotelName || "Grand Horizon"} · {displayTable}
              </p>
              <p className="text-[11px] text-[var(--urqr-text-secondary)]">
                Scan the QR above or tap PhonePe / Google Pay / Paytm below to pay, then tap{" "}
                <span className="font-semibold">
                  {selectedAppMeta ? `Complete ${selectedAppMeta.label} Payment` : "I've Paid via UPI"}
                </span>.
              </p>
            </div>

            {/* Direct UPI App Picker */}
            <div className="w-full space-y-2 pt-1 text-left">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--urqr-text-muted)]">
                Pay Using UPI App
              </p>
              <div className="grid grid-cols-2 gap-2">
                {UPI_APPS.map((app) => {
                  const isActive = selectedApp === app.id;
                  const appHref = buildAppSpecificUpiHref(scannableUpiUri, app.schemePrefix);
                  return (
                    <a
                      key={app.id}
                      href={appHref}
                      data-testid={
                        app.id === "OTHER"
                          ? "upi-deeplink-anchor"
                          : `upi-app-${app.id.toLowerCase()}`
                      }
                      onClick={(e) => {
                        handleSelectUpiApp(app);
                        if (app.id !== "OTHER") {
                          // Prevent abrupt browser error pages when desktop browsers lack custom app schemes
                          e.preventDefault();
                        }
                      }}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-bold transition ${
                        isActive
                          ? "ring-2 ring-[var(--urqr-primary)] shadow-xs " + app.accentClass
                          : app.accentClass
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{app.label}</span>
                    </a>
                  );
                })}
              </div>

              {selectedAppMeta ? (
                <div
                  role="status"
                  data-testid="selected-upi-app-status"
                  className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/45 px-3 py-2 text-[11px] font-semibold text-[var(--urqr-on-success-container)]"
                >
                  <span>Selected {selectedAppMeta.label} for {formatINR(effectiveAmountPaise)}</span>
                  <a
                    href={buildAppSpecificUpiHref(scannableUpiUri, selectedAppMeta.schemePrefix)}
                    className="inline-flex items-center gap-1 underline shrink-0"
                  >
                    <span>Open App</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              ) : null}
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row pt-1">
              <button
                type="button"
                onClick={() => {
                  try {
                    void navigator.clipboard?.writeText(scannableUpiUri);
                    setCopiedNotice("UPI payment link copied");
                    window.setTimeout(() => setCopiedNotice(null), 2000);
                  } catch {
                    setCopiedNotice("UPI ID: urqr@upi");
                  }
                }}
                className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] transition hover:bg-[var(--urqr-surface-container)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
                <span>{copiedNotice || "Copy UPI Link"}</span>
              </button>

              <button
                type="button"
                data-testid="check-payment-status-btn"
                onClick={() => void refetch()}
                className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] transition hover:bg-[var(--urqr-surface-container)]"
              >
                <RefreshCw
                  className="h-3.5 w-3.5 text-[var(--urqr-primary)]"
                  aria-hidden="true"
                />
                <span>Check Payment Status</span>
              </button>
            </div>

            {draft?.isSplitShare && draft.chairCode ? (
              <button
                type="button"
                data-testid="cancel-split-share-upi-btn"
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

            {showHostedRedirectButton && draft?.paymentUrl ? (
              <a
                href={draft.paymentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Hosted Gateway</span>
              </a>
            ) : null}
          </section>
        </div>
      ) : null}

      <PaymentAlertDialog
        open={alertDialogOpen}
        failure={activeFailure}
        waiterFallbackPending={waiterFallbackPending}
        isSplitShare={Boolean(draft?.isSplitShare)}
        onClose={() => setAlertDialogOpen(false)}
        onRetry={handleRetryFreshUpi}
        onBackToSplit={() => void handleBackToSplitAndCancel()}
        onSwitchMethod={
          draft?.isSplitShare
            ? undefined
            : () => {
                setAlertDialogOpen(false);
                setPaymentSelection("CARD", "SELF_PAY");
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

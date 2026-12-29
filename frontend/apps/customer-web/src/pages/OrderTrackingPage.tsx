import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import type { PublicOrderStatus } from "@urqr/types";
import {
  ArrowRight,
  Bell,
  Clock,
  PlusCircle,
  ReceiptText,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import {
  CardPaymentIcon,
  CentrifugoConnectedIcon,
  OfflineBufferedIcon,
} from "../components/icons/UrqrCustomerIcons";
import {
  ErrorRecoveryState,
  OrderTrackingSkeleton,
} from "../components/CustomerStates";
import { StitchOrderItemCard } from "../components/stitch/StitchOrderItemCard";
import { StitchTopHeader } from "../components/stitch/StitchTopHeader";
import { fetchPublicOrder, isCustomerApiError, type PublicOrderTrackingExtended } from "../lib/customerApi";
import {
  compareOrdersChronologically,
  formatGstRateLabel,
  formatINR,
  isOrderSettledPaid,
} from "../lib/money";
import {
  subscribeToPublicOrder,
  type PublicRealtimeConnectionState,
} from "../lib/publicRealtimeClient";
import { customerQueryKeys } from "../lib/queryClient";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { computeCartTotals, useCartStore } from "../stores/cartStore";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

const TRACKING_STEPS: Array<{
  status: Exclude<PublicOrderStatus, "CANCELLED">;
  label: string;
  headline: string;
}> = [
  { status: "QUEUED", label: "Placed", headline: "Order Placed" },
  { status: "PREPARING", label: "Preparing", headline: "Preparing in Kitchen" },
  { status: "READY", label: "Ready", headline: "Plating & Quality Check" },
  { status: "SERVED", label: "Served", headline: "Served to Table" },
];

function groupTrackedOrderItems(
  items: PublicOrderTrackingExtended["items"],
  fallbackStatus: PublicOrderStatus,
) {
  const groups: Array<{
    item: PublicOrderTrackingExtended["items"][number];
    addonCounts: Map<string, number>;
  }> = [];
  const byKey = new Map<string, number>();

  for (const item of items) {
    const status = item.kitchenStatus ?? fallbackStatus;
    const addonsKey = (item.addons ?? [])
      .map((addon) => addon.trim())
      .filter(Boolean)
      .sort()
      .join("|");
    const key = `${item.menuItemId || item.name.trim().toLowerCase()}::${addonsKey}::${(item.notes ?? "").trim()}::${status}`;
    const existingIdx = byKey.get(key);
    if (existingIdx === undefined) {
      const addonCounts = new Map<string, number>();
      for (const addon of item.addons ?? []) {
        const label = addon.trim();
        if (label) addonCounts.set(label, (addonCounts.get(label) ?? 0) + item.quantity);
      }
      byKey.set(key, groups.length);
      groups.push({
        item: { ...item },
        addonCounts,
      });
    } else {
      const target = groups[existingIdx];
      const sumOptional = (a?: number | null, b?: number | null) =>
        typeof a === "number" || typeof b === "number"
          ? (typeof a === "number" ? a : 0) + (typeof b === "number" ? b : 0)
          : undefined;
      const mergedPreTax = sumOptional(
        target.item.preTaxTotalPaise,
        item.preTaxTotalPaise,
      );
      const mergedDiscount = sumOptional(target.item.discountPaise, item.discountPaise);
      const mergedCgst = sumOptional(target.item.cgstPaise, item.cgstPaise);
      const mergedSgst = sumOptional(target.item.sgstPaise, item.sgstPaise);
      const mergedVat = sumOptional(target.item.vatPaise, item.vatPaise);
      target.item = {
        ...target.item,
        quantity: target.item.quantity + item.quantity,
        lineTotalPaise: target.item.lineTotalPaise + item.lineTotalPaise,
        ...(mergedPreTax !== undefined ? { preTaxTotalPaise: mergedPreTax } : {}),
        ...(mergedDiscount !== undefined ? { discountPaise: mergedDiscount } : {}),
        ...(mergedCgst !== undefined ? { cgstPaise: mergedCgst } : {}),
        ...(mergedSgst !== undefined ? { sgstPaise: mergedSgst } : {}),
        ...(mergedVat !== undefined ? { vatPaise: mergedVat } : {}),
      };
      for (const addon of item.addons ?? []) {
        const label = addon.trim();
        if (label) target.addonCounts.set(label, (target.addonCounts.get(label) ?? 0) + item.quantity);
      }
    }
  }

  return groups.map(({ item, addonCounts }) => ({
    ...item,
    addons: Array.from(addonCounts.entries()).map(([label, count]) =>
      count > 1 ? `+ ${count}× ${label}` : `+ ${label}`,
    ),
  }));
}

function formatRoundEtaDisplay(
  trackedOrder: PublicOrderTrackingExtended,
  elapsedMinutes: number,
): { text: string; tone: "active" | "overdue" | "ready" | "done" } | null {
  if (trackedOrder.liveEtaEnabled === false) return null;
  if (trackedOrder.kitchenStatus === "CANCELLED") return null;
  if (trackedOrder.kitchenStatus === "SERVED") {
    return { text: trackedOrder.etaLabel ?? "Served to Chair", tone: "done" };
  }
  if (trackedOrder.kitchenStatus === "READY") {
    return {
      text: trackedOrder.etaLabel ?? "Ready · Coming to Chair",
      tone: "ready",
    };
  }
  if (trackedOrder.etaStatus === "FINISHING_UP" || trackedOrder.etaOverdue) {
    return { text: "Finishing Up Now", tone: "overdue" };
  }
  if (
    trackedOrder.etaMinMinutes != null &&
    trackedOrder.etaMaxMinutes != null
  ) {
    const nextMax = trackedOrder.etaMaxMinutes - elapsedMinutes;
    if (nextMax <= 0) {
      return { text: "Finishing Up Now", tone: "overdue" };
    }
    const nextMin = Math.max(1, trackedOrder.etaMinMinutes - elapsedMinutes);
    return {
      text: `~${nextMin}–${Math.max(nextMin + 1, nextMax)} min`,
      tone: "active",
    };
  }
  return trackedOrder.etaLabel
    ? { text: trackedOrder.etaLabel, tone: "active" }
    : null;
}

export interface OrderTrackingPageProps {
  orderId: string;
  searchToken?: string;
}

export function OrderTrackingPage({
  orderId,
  searchToken,
}: OrderTrackingPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const qrToken = useSessionStore((state) => state.qrToken);
  const tableLabel = useSessionStore((state) => state.tableLabel);
  const clearSession = useSessionStore((state) => state.clearSession);
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const draftCartItems = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clearCart);
  const draftCartTotals = useMemo(
    () => computeCartTotals(draftCartItems),
    [draftCartItems],
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const savePendingBillBatch = useSessionStore(
    (state) => state.savePendingBillBatch,
  );
  const recordSettledBillBatch = useSessionStore(
    (state) => state.recordSettledBillBatch,
  );
  const getPendingBillOrderIds = useSessionStore(
    (state) => state.getPendingBillOrderIds,
  );
  const settledBatchSavedRef = useRef<string | null>(null);
  const [realtimeState, setRealtimeState] =
    useState<PublicRealtimeConnectionState>("idle");
  const [statusAnnouncement, setStatusAnnouncement] = useState("");
  const [syncAnchor, setSyncAnchor] = useState<{
    orderId: string;
    receivedClientMs: number;
  } | null>(null);
  const [clientTickMs, setClientTickMs] = useState(() => Date.now());

  const queryKey = customerQueryKeys.order(orderId, trackingToken);

  const {
    data: order,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 5_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    refetchInterval: (query) => {
      if (isCustomerApiError(query.state.error) && query.state.error.status === 429) {
        return 30_000;
      }
      return realtimeState === "connected" ? 25_000 : 3_500;
    },
  });

  const effectiveHotelCode =
    hotelCode || (order?.chairCode ? CHAIR_ROUTE_SENTINEL : null);
  const effectiveTableCode =
    tableCode || order?.chairCode || order?.tableCode || null;

  const { activeOrders: siblingTableOrders } = useActiveTableOrders(
    effectiveHotelCode,
    effectiveTableCode,
    orderId,
    {
      sourceOrder:
        orderId && trackingToken ? { orderId, trackingToken } : undefined,
    },
  );

  useEffect(() => {
    if (!orderId || !trackingToken) return;

    const unsubscribe = subscribeToPublicOrder({
      orderId,
      trackingToken,
      onConnectionStateChange: (nextState) => setRealtimeState(nextState),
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
                  ...(event.itemId && event.itemKitchenStatus
                    ? {
                        items: prev.items.map((item) =>
                          item.id === event.itemId
                            ? {
                                ...item,
                                kitchenStatus: event.itemKitchenStatus,
                                kitchenUpdatedAt: event.updatedAt ?? item.kitchenUpdatedAt,
                              }
                            : item,
                        ),
                      }
                    : !event.itemId && event.kitchenStatus
                      ? {
                          items: prev.items.map((item) => {
                            const currentItemStatus =
                              item.kitchenStatus ?? prev.kitchenStatus;
                            if (currentItemStatus === "CANCELLED") {
                              return item;
                            }
                            if (
                              event.kitchenStatus === "CANCELLED" ||
                              event.kitchenStatus === "SERVED" ||
                              (event.kitchenStatus === "READY" &&
                                (currentItemStatus === "QUEUED" ||
                                  currentItemStatus === "PREPARING")) ||
                              (event.kitchenStatus === "PREPARING" &&
                                currentItemStatus === "QUEUED")
                            ) {
                              return {
                                ...item,
                                kitchenStatus: event.kitchenStatus,
                                kitchenUpdatedAt:
                                  event.updatedAt ?? item.kitchenUpdatedAt,
                              };
                            }
                            return item;
                          }),
                        }
                      : {}),
                  kitchenUpdatedAt: event.updatedAt ?? prev.kitchenUpdatedAt,
                  updatedAt: event.updatedAt ?? prev.updatedAt,
                }
              : prev,
        );
        if (event.itemId && event.itemKitchenStatus) {
          setStatusAnnouncement(`Item status updated to ${event.itemKitchenStatus}.`);
        } else if (event.kitchenStatus) {
          setStatusAnnouncement(`Order status updated to ${event.kitchenStatus}.`);
        } else if (event.paymentStatus) {
          setStatusAnnouncement(`Payment status updated to ${event.paymentStatus}.`);
        }
        if (
          event.itemsUpdated ||
          Boolean(event.kitchenStatus || event.itemKitchenStatus) ||
          (event.paymentStatus?.toUpperCase() === "PAID" &&
            (!event.paymentMode || !event.receiptNumber))
        ) {
          void queryClient.invalidateQueries({
            queryKey: customerQueryKeys.order(orderId, trackingToken),
          });
          if (event.itemsUpdated) {
            void queryClient.invalidateQueries({
              queryKey: ["public-chair-active-orders"],
            });
            void queryClient.invalidateQueries({
              queryKey: ["public-order-chair-orders"],
            });
          }
        }
      },
    });

    return () => {
      unsubscribe();
    };
  }, [orderId, trackingToken, queryClient]);

  const { combinedOrders, numberedOrdersNewestFirst } = useMemo(() => {
    if (!order) return { combinedOrders: [], numberedOrdersNewestFirst: [] };
    const seen = new Set<string>([order.orderId]);
    const list = [order];
    for (const entry of siblingTableOrders) {
      if (!seen.has(entry.order.orderId)) {
        seen.add(entry.order.orderId);
        list.push(entry.order);
      }
    }
    list.sort(compareOrdersChronologically);
    const numbered = list.map((ord, idx) => ({
      order: ord,
      roundNumber: idx + 1,
    }));
    return {
      combinedOrders: list,
      numberedOrdersNewestFirst: [...numbered].reverse(),
    };
  }, [order, siblingTableOrders]);

  const activeStepIndex = useMemo(() => {
    if (!order || order.kitchenStatus === "CANCELLED") return -1;
    const activeOrders = combinedOrders.filter(
      (ord) => ord.kitchenStatus !== "CANCELLED" && !isOrderSettledPaid(ord),
    );
    if (activeOrders.length > 1) {
      const indices = activeOrders
        .map((ord) =>
          TRACKING_STEPS.findIndex((step) => step.status === ord.kitchenStatus),
        )
        .filter((idx) => idx >= 0);
      if (indices.length > 0) {
        return Math.min(...indices);
      }
    }
    return TRACKING_STEPS.findIndex(
      (step) => step.status === order.kitchenStatus,
    );
  }, [combinedOrders, order]);

  const isPrimaryOrderFinished =
    order?.kitchenStatus === "SERVED" ||
    order?.kitchenStatus === "READY" ||
    order?.kitchenStatus === "CANCELLED";

  useEffect(() => {
    if (!order?.orderId || !order?.serverTime) return;
    const parsedServerMs = Date.parse(order.serverTime);
    if (!Number.isFinite(parsedServerMs)) return;
    setSyncAnchor({
      orderId: order.orderId,
      receivedClientMs: Date.now(),
    });
  }, [order?.orderId, order?.serverTime]);

  useEffect(() => {
    if (!order || order.liveEtaEnabled === false || isPrimaryOrderFinished) {
      return;
    }
    const timerId = window.setInterval(() => {
      setClientTickMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timerId);
  }, [order, isPrimaryOrderFinished]);

  const elapsedSinceSyncMinutes = useMemo(() => {
    if (!syncAnchor || !order || syncAnchor.orderId !== order.orderId) return 0;
    return Math.max(
      0,
      Math.floor((clientTickMs - syncAnchor.receivedClientMs) / 60_000),
    );
  }, [clientTickMs, order, syncAnchor]);

  const primaryEtaBadge = useMemo(
    () =>
      order ? formatRoundEtaDisplay(order, elapsedSinceSyncMinutes) : null,
    [order, elapsedSinceSyncMinutes],
  );

  const isChairOrder =
    effectiveHotelCode === CHAIR_ROUTE_SENTINEL || Boolean(order?.chairCode);
  const displayTable = formatCustomerSeatLabel({
    hotelCode: effectiveHotelCode,
    tableCode: effectiveTableCode,
    chairCode: order?.chairCode,
    tableLabel: order?.tableLabel ?? tableLabel,
  });
  const currentHeadline =
    activeStepIndex >= 0
      ? TRACKING_STEPS[activeStepIndex].status === "SERVED" && isChairOrder
        ? "Served to Chair"
        : TRACKING_STEPS[activeStepIndex].headline
      : "Order Cancelled";

  const unpaidBillOrders = useMemo(
    () =>
      combinedOrders.filter(
        (ord) =>
          !isOrderSettledPaid(ord) &&
          ord.kitchenStatus !== "CANCELLED" &&
          !settledOrderIds.includes(ord.orderId),
      ),
    [combinedOrders, settledOrderIds],
  );
  const unpaidBillOrdersKey = unpaidBillOrders.map((o) => o.orderId).join(",");
  const isCurrentTrackingOrderPaid = isOrderSettledPaid(order);

  useEffect(() => {
    if (!unpaidBillOrdersKey) return;
    const ids = unpaidBillOrdersKey.split(",").filter(Boolean);
    if (ids.length > 1) {
      savePendingBillBatch(ids);
    }
  }, [savePendingBillBatch, unpaidBillOrdersKey]);

  useEffect(() => {
    if (
      !isCurrentTrackingOrderPaid ||
      settledOrderIds.includes(orderId) ||
      unpaidBillOrders.length > 0
    ) {
      return;
    }
    const alreadyHandled = settledBatchSavedRef.current === orderId;
    settledBatchSavedRef.current = orderId;
    const paidCombinedIds = combinedOrders
      .filter(
        (ord) => ord.kitchenStatus !== "CANCELLED" && isOrderSettledPaid(ord),
      )
      .map((ord) => ord.orderId);
    const unsettledSessionIds =
      effectiveHotelCode && effectiveTableCode
        ? useSessionStore
            .getState()
            .orderHistory.filter(
              (entry) =>
                entry.hotelCode === effectiveHotelCode &&
                entry.tableCode === effectiveTableCode &&
                !settledOrderIds.includes(entry.orderId),
            )
            .map((entry) => entry.orderId)
        : [];
    recordSettledBillBatch(
      Array.from(
        new Set([
          orderId,
          ...getPendingBillOrderIds(orderId),
          ...paidCombinedIds,
          ...unsettledSessionIds,
        ]),
      ),
    );
    if (!alreadyHandled) {
      void navigate({
        to: "/order/$orderId/confirmed",
        params: { orderId },
        search: trackingToken ? { token: trackingToken } : {},
        replace: true,
      });
    }
  }, [
    combinedOrders,
    effectiveHotelCode,
    effectiveTableCode,
    getPendingBillOrderIds,
    isCurrentTrackingOrderPaid,
    navigate,
    orderId,
    recordSettledBillBatch,
    settledOrderIds,
    trackingToken,
    unpaidBillOrders.length,
  ]);

  const activeNonCancelledOrders = useMemo(
    () => combinedOrders.filter((ord) => ord.kitchenStatus !== "CANCELLED"),
    [combinedOrders],
  );
  const billOrders =
    unpaidBillOrders.length > 0 ? unpaidBillOrders : activeNonCancelledOrders;
  const totalItems = activeNonCancelledOrders.reduce(
    (sum, ord) =>
      sum +
      ord.items.reduce(
        (itemSum, entry) =>
          entry.kitchenStatus === "CANCELLED" ? itemSum : itemSum + entry.quantity,
        0,
      ),
    0,
  );
  const combinedTableTotalPaise = billOrders.reduce(
    (sum, ord) => sum + ord.totalPaise,
    0,
  );
  const combinedPaidPaise = Math.min(
    combinedTableTotalPaise,
    billOrders.reduce(
      (sum, ord) =>
        sum +
        (isOrderSettledPaid(ord)
          ? ord.totalPaise
          : Math.max(0, ord.paidPaise ?? 0)),
      0,
    ),
  );
  const combinedRemainingPaise = Math.max(
    0,
    combinedTableTotalPaise - combinedPaidPaise,
  );
  const isPartialChairPayment =
    combinedPaidPaise > 0 && combinedRemainingPaise > 0;

  const liveBadge = (
    <span
      data-testid="realtime-status-badge"
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-2.5 py-1"
    >
      <span className="relative flex h-3.5 w-3.5 items-center justify-center" aria-hidden="true">
        {realtimeState === "connected" ? (
          <CentrifugoConnectedIcon size={14} className="text-[var(--urqr-primary)]" />
        ) : (
          <span
            className="relative inline-flex h-2 w-2 rounded-full bg-[var(--urqr-text-muted)]"
            aria-hidden="true"
          />
        )}
      </span>
      <span
        className={`text-[12px] font-medium leading-[16px] ${
          realtimeState === "connected"
            ? "text-[var(--urqr-primary)]"
            : "text-[var(--urqr-text-muted)]"
        }`}
      >
        {realtimeState === "connected" ? "Live" : "Syncing"}
      </span>
    </span>
  );

  const isExpiredTracking =
    isError &&
    isCustomerApiError(error) &&
    (error.code === "NOT_FOUND" || error.code === "FORBIDDEN");

  useEffect(() => {
    if (isExpiredTracking) {
      clearCart();
      clearSession();
    }
  }, [clearCart, clearSession, isExpiredTracking]);

  if (isExpiredTracking) {
    return <Navigate to="/invalid-qr" replace />;
  }

  return (
    <div className="h-dvh w-full overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div
        data-testid="customer-order-page"
        className="relative mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]"
      >
        <div className="urqr-visually-hidden" aria-live="polite" role="status">
          {statusAnnouncement}
        </div>

        <StitchTopHeader
          title="Order Tracking"
          subtitle={displayTable}
          backLabel="Back to menu"
          onBack={
            hotelCode && tableCode
              ? () =>
                  void (hotelCode === CHAIR_ROUTE_SENTINEL
                    ? navigate({
                        to: "/c/$chairCode",
                        params: { chairCode: tableCode },
                        search: qrToken ? { t: qrToken } : {},
                      })
                    : navigate({
                        to: "/h/$hotelCode/t/$tableCode",
                        params: { hotelCode, tableCode },
                      }))
              : undefined
          }
          rightSlot={
            <div className="flex items-center gap-2">
              {liveBadge}
              {hotelCode && tableCode ? (
                hotelCode === CHAIR_ROUTE_SENTINEL ? (
                  <Link
                    to="/c/$chairCode/assistance"
                    params={{ chairCode: tableCode }}
                    search={qrToken ? { t: qrToken } : {}}
                    aria-label="Call waiter"
                    data-testid="customer-call-waiter"
                    className="urqr-focus inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <Link
                    to="/h/$hotelCode/t/$tableCode/assistance"
                    params={{ hotelCode, tableCode }}
                    search={qrToken ? { qr_token: qrToken } : {}}
                    aria-label="Call waiter"
                    data-testid="customer-call-waiter"
                    className="urqr-focus inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )
              ) : null}
            </div>
          }
        />

        {!isOnline ? (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex shrink-0 items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--urqr-warning)]"
          >
            <OfflineBufferedIcon size={16} className="shrink-0" />
            <span>
              You are offline. Live updates will resume when connected.
            </span>
          </div>
        ) : null}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain bg-[var(--urqr-bg)] px-3.5 py-3"
        >
          {isLoading ? <OrderTrackingSkeleton /> : null}

          {isError && !order ? (
            <ErrorRecoveryState
              title={
                !isOnline
                  ? "You're offline"
                  : "Unable to load order tracking"
              }
              message={
                isCustomerApiError(error)
                  ? error.message
                  : "Could not fetch order status. Please try again."
              }
              isOffline={!isOnline}
              onRetry={() => {
                void refetch();
              }}
            />
          ) : null}

          {order ? (
            <>
              {/* Live Status Banner Card (matches live_order_tracking_verdant_home_mobile/code.html) */}
              <section
                aria-label="Current order status"
                className="flex flex-col gap-2 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <span className="min-w-0 break-words font-[var(--urqr-font-mono)] text-[12px] leading-[16px] tabular-nums text-[var(--urqr-text-muted)]">
                      {numberedOrdersNewestFirst.length > 1
                        ? `Orders ${numberedOrdersNewestFirst.map(({ order: ord }) => `#${ord.orderNumber}`).join(", ")}`
                        : `Order #${order.orderNumber}`}
                    </span>
                    {primaryEtaBadge ? (
                      <span
                        data-testid="order-eta-badge"
                        className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          primaryEtaBadge.tone === "overdue"
                            ? "bg-[#FEF6E7] text-[#B56E18] border border-[#F3D9A4]"
                            : primaryEtaBadge.tone === "ready" ||
                                primaryEtaBadge.tone === "done"
                              ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-primary-active)] border border-[var(--urqr-success-border)]"
                              : "bg-[var(--urqr-surface-alt)] text-[var(--urqr-text)] border border-[var(--urqr-border)]"
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{primaryEtaBadge.text}</span>
                      </span>
                    ) : null}
                  </div>
                  <h1 className="font-[var(--urqr-font-display)] text-[20px] font-semibold leading-[28px] tracking-[-0.1px] text-[var(--urqr-text)]">
                    {currentHeadline}
                  </h1>
                </div>

                {order.liveEtaEnabled !== false &&
                order.stationProgress &&
                order.stationProgress.length > 0 &&
                order.kitchenStatus !== "CANCELLED" ? (
                  <div
                    data-testid="order-station-progress"
                    className="flex flex-wrap gap-1.5 pt-0.5"
                  >
                    {order.stationProgress.map((st) => (
                      <span
                        key={st.stationCode}
                        data-testid={`station-progress-${st.stationCode}`}
                        className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                          st.status === "READY" || st.status === "SERVED"
                            ? "border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/60 text-[var(--urqr-primary-active)]"
                            : st.overdue || st.status === "FINISHING_UP"
                              ? "border-[#F3D9A4] bg-[#FEF6E7] text-[#B56E18]"
                              : "border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text-secondary)]"
                        }`}
                      >
                        <span className="font-semibold">{st.stationLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">
                          {st.etaLabel ??
                            `${st.completedCount}/${st.itemCount} Done`}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {order.kitchenStatus === "CANCELLED" ? (
                  <div
                    role="status"
                    data-testid="order-cancelled-banner"
                    className="flex items-start gap-2 rounded-[8px] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] p-2.5 text-[var(--urqr-error)]"
                  >
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="text-xs font-medium">
                      Order Cancelled — Please speak with your server or place a new order.
                    </p>
                  </div>
                ) : (
                  /* Accessible & QA milestone state preserved without cluttering single-item tracker UI */
                  <ol
                    aria-label="Order milestones"
                    data-testid="tracking-progress-bars"
                    className="urqr-visually-hidden"
                  >
                    {TRACKING_STEPS.map((step, index) => (
                      <li
                        key={step.status}
                        aria-current={index === activeStepIndex ? "step" : undefined}
                        data-testid={`tracking-step-${step.status}`}
                      >
                        {step.label}
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {/* Separate Per-Item Live Tracking Card */}
              <section
                aria-label="Live tracking per item"
                className="flex flex-col gap-3 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[24px] text-[var(--urqr-text)]">
                    Item Live Tracking
                  </h2>
                  <span className="text-[12px] font-medium text-[var(--urqr-text-muted)]">
                    {totalItems} {totalItems === 1 ? "item" : "items"}
                  </span>
                </div>

                <div className="flex flex-col gap-3">
                  {numberedOrdersNewestFirst.length > 1
                    ? numberedOrdersNewestFirst.map(({ order: trackedOrder, roundNumber }) => {
                        const roundEta = formatRoundEtaDisplay(
                          trackedOrder,
                          trackedOrder.orderId === order.orderId
                            ? elapsedSinceSyncMinutes
                            : 0,
                        );
                        return (
                        <div
                          key={trackedOrder.orderId}
                          data-testid={`customer-order-group-${trackedOrder.orderId}`}
                          className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)]/30 p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-dashed border-[var(--urqr-border)] pb-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="inline-flex items-center rounded bg-[var(--urqr-primary)]/12 px-1.5 py-0.5 text-[10px] font-bold text-[var(--urqr-primary-active)]">
                                Order {roundNumber}
                              </span>
                              {roundEta ? (
                                <span
                                  data-testid={`round-eta-${trackedOrder.orderId}`}
                                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    roundEta.tone === "overdue"
                                      ? "bg-[#FEF6E7] text-[#B56E18]"
                                      : roundEta.tone === "ready" || roundEta.tone === "done"
                                        ? "bg-[var(--urqr-success-bg)] text-[var(--urqr-primary-active)]"
                                        : "bg-[var(--urqr-surface)] text-[var(--urqr-text-muted)]"
                                  }`}
                                >
                                  <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  <span>{roundEta.text}</span>
                                </span>
                              ) : null}
                            </div>
                            <span className="min-w-0 break-all font-mono text-[11px] font-semibold text-[var(--urqr-text-muted)]">
                              #{trackedOrder.orderNumber}
                            </span>
                          </div>
                          {groupTrackedOrderItems(trackedOrder.items, trackedOrder.kitchenStatus).map((item, idx) => (
                            <StitchOrderItemCard
                              key={`${trackedOrder.orderId}-${item.id ?? item.menuItemId}-${idx}`}
                              item={item}
                              kitchenStatus={item.kitchenStatus ?? trackedOrder.kitchenStatus}
                              liveEtaEnabled={trackedOrder.liveEtaEnabled !== false}
                              elapsedSinceSyncMinutes={
                                trackedOrder.orderId === order.orderId
                                  ? elapsedSinceSyncMinutes
                                  : 0
                              }
                            />
                          ))}
                        </div>
                        );
                      })
                    : combinedOrders.flatMap((trackedOrder) =>
                        groupTrackedOrderItems(trackedOrder.items, trackedOrder.kitchenStatus).map((item, idx) => (
                          <StitchOrderItemCard
                            key={`${trackedOrder.orderId}-${item.id ?? item.menuItemId}-${idx}`}
                            item={item}
                            kitchenStatus={item.kitchenStatus ?? trackedOrder.kitchenStatus}
                            liveEtaEnabled={trackedOrder.liveEtaEnabled !== false}
                            elapsedSinceSyncMinutes={
                              trackedOrder.orderId === order.orderId
                                ? elapsedSinceSyncMinutes
                                : 0
                            }
                          />
                        )),
                      )}
                </div>

                {draftCartTotals.itemCount > 0 ? (
                  <div
                    data-testid="pending-draft-cart-banner"
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ShoppingBag
                        className="h-4 w-4 shrink-0 text-[var(--urqr-primary)]"
                        aria-hidden="true"
                      />
                      <span className="text-[12px] font-medium text-[var(--urqr-text)] break-words">
                        {draftCartTotals.itemCount}{" "}
                        {draftCartTotals.itemCount === 1 ? "item" : "items"} waiting in Your Order
                      </span>
                    </div>
                    <Link
                      to="/cart"
                      className="urqr-focus inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--urqr-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
                    >
                      <span>View Cart</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}

                {/* Highlighted Unified Chair Bill Totals */}
                <div className="flex flex-col gap-1.5 border-t border-dashed border-[var(--urqr-border)] pt-3 text-[12px] text-[var(--urqr-text-muted)]">
                  {(() => {
                    const billSubtotalPaise = billOrders.reduce(
                      (sum, entry) => sum + entry.subtotalPaise,
                      0,
                    );
                    const billDiscountPaise = billOrders.reduce(
                      (sum, entry) => sum + (entry.discountPaise ?? 0),
                      0,
                    );
                    const billTaxablePaise = Math.max(
                      0,
                      billSubtotalPaise - billDiscountPaise,
                    );
                    const billTaxPaise = billOrders.reduce(
                      (sum, entry) => sum + entry.taxPaise,
                      0,
                    );
                    const billCgstPaise = billOrders.reduce(
                      (sum, entry) =>
                        sum + (entry.cgstPaise ?? Math.round(entry.taxPaise / 2)),
                      0,
                    );
                    const billSgstPaise = billOrders.reduce((sum, entry) => {
                      const c =
                        entry.cgstPaise ?? Math.round(entry.taxPaise / 2);
                      return sum + (entry.sgstPaise ?? entry.taxPaise - c);
                    }, 0);
                    const otherTax = Math.max(
                      0,
                      billTaxPaise - billCgstPaise - billSgstPaise,
                    );
                    return (
                      <>
                        <div className="flex justify-between">
                          <span>Item Subtotal</span>
                          <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                            {formatINR(billSubtotalPaise)}
                          </span>
                        </div>
                        {billDiscountPaise > 0 ? (
                          <div className="flex justify-between">
                            <span>Discount</span>
                            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-primary-active)]">
                              −{formatINR(billDiscountPaise)}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex justify-between">
                          <span>
                            {formatGstRateLabel("CGST", billCgstPaise, billTaxablePaise)}
                          </span>
                          <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                            {formatINR(billCgstPaise)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>
                            {formatGstRateLabel("SGST", billSgstPaise, billTaxablePaise)}
                          </span>
                          <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                            {formatINR(billSgstPaise)}
                          </span>
                        </div>
                        {otherTax > 0 ? (
                          <div className="flex justify-between">
                            <span>Other Tax / VAT</span>
                            <span className="font-[var(--urqr-font-mono)] font-medium tabular-nums text-[var(--urqr-text)]">
                              {formatINR(otherTax)}
                            </span>
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                  {isPartialChairPayment ? (
                    <>
                      <div className="flex items-center justify-between text-[var(--urqr-text-secondary)]">
                        <span>Full Chair Bill</span>
                        <span className="font-[var(--urqr-font-mono)] font-semibold tabular-nums text-[var(--urqr-text)]">
                          {formatINR(combinedTableTotalPaise)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#15803D]">
                        <span className="font-medium">Paid So Far</span>
                        <span className="font-[var(--urqr-font-mono)] font-bold tabular-nums">
                          −{formatINR(combinedPaidPaise)}
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="mt-1 flex items-center justify-between rounded-[10px] border border-[var(--urqr-success-border)]/80 bg-[var(--urqr-success-bg)]/65 px-3 py-2 text-[14px] font-bold text-[var(--urqr-text)]">
                    <span>
                      {isPartialChairPayment ? "Remaining Payable" : "Total Payable"}
                    </span>
                    <span
                      data-testid="tracked-order-total"
                      className="font-[var(--urqr-font-mono)] text-[16px] tabular-nums text-[var(--urqr-primary-active)]"
                    >
                      {formatINR(
                        isPartialChairPayment
                          ? combinedRemainingPaise
                          : combinedTableTotalPaise,
                      )}
                    </span>
                  </div>
                </div>
              </section>
            </>
          ) : null}
        </main>

        {/* Bottom Pre-Payment / Receipt Action Bar */}
        {order ? (
          <footer className="z-20 flex shrink-0 flex-col gap-2 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            {effectiveHotelCode && effectiveTableCode ? (
              effectiveHotelCode === CHAIR_ROUTE_SENTINEL ? (
                <Link
                  to="/c/$chairCode"
                  params={{ chairCode: effectiveTableCode }}
                  search={qrToken ? { t: qrToken } : {}}
                  className="urqr-focus inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[13px] font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <PlusCircle className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
                  <span>Add Items</span>
                </Link>
              ) : (
                <Link
                  to="/h/$hotelCode/t/$tableCode"
                  params={{ hotelCode: effectiveHotelCode, tableCode: effectiveTableCode }}
                  className="urqr-focus inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-4 py-2.5 text-[13px] font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <PlusCircle className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
                  <span>Add Items</span>
                </Link>
              )
            ) : null}
            {activeNonCancelledOrders.length > 0 &&
            unpaidBillOrders.length === 0 &&
            combinedRemainingPaise <= 0 &&
            combinedOrders.every(
              (ord) =>
                ord.kitchenStatus === "CANCELLED" ||
                (isOrderSettledPaid(ord) && (ord.balanceDuePaise ?? 0) <= 0),
            ) ? (
              <Link
                to="/order/$orderId/receipt"
                params={{ orderId: order.orderId }}
                search={trackingToken ? { token: trackingToken } : {}}
                className="urqr-focus inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
              >
                <ReceiptText className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>View Receipt</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            ) : unpaidBillOrders.length > 0 ? (
              activeNonCancelledOrders.length > 0 &&
              activeNonCancelledOrders.every((trackedOrder) => {
                const activeItems = trackedOrder.items.filter(
                  (item) => item.kitchenStatus !== "CANCELLED",
                );
                if (activeItems.length === 0) {
                  return trackedOrder.kitchenStatus === "SERVED";
                }
                return activeItems.every(
                  (item) =>
                    (item.kitchenStatus ?? trackedOrder.kitchenStatus) === "SERVED",
                );
              }) ? (
                <div className="flex w-full flex-col gap-2">
                  <Link
                    to="/order/$orderId/payment"
                    params={{ orderId: order.orderId }}
                    search={
                      trackingToken
                        ? isPartialChairPayment
                          ? { token: trackingToken, split: "1" }
                          : { token: trackingToken }
                        : isPartialChairPayment
                          ? { split: "1" }
                          : {}
                    }
                    className="urqr-focus inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
                  >
                    <CardPaymentIcon size={16} className="shrink-0" />
                    <span>
                      {isPartialChairPayment
                        ? `Pay Remaining ${formatINR(combinedRemainingPaise)}`
                        : "Proceed to Pay"}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold text-[var(--urqr-on-primary)] opacity-50"
                >
                  <CardPaymentIcon size={16} className="shrink-0" />
                  <span>Proceed to Pay</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )
            ) : null}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

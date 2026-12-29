import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star, Wallet, XCircle } from "lucide-react";
import { PaymentMethodSchema, type PaymentMethod } from "@urqr/types";
import axios from "axios";
import { useAuthStore } from "../../lib/authStore";
import { apiClient } from "../../lib/apiClient";
import { useHotelProfile } from "../../lib/useHotelProfile";
import { HOTEL_SETTINGS_KEY, getHotelSettings } from "../../lib/hotelSettingsApi";
import {
  CHAIR_SPLIT_SESSION_KEY,
  getChairSplitSession,
  getLiveChairs,
  LIVE_CHAIRS_KEY,
  settleChairRemainingBalance,
  vacateChair,
} from "../../lib/chairsApi";
import type { ChairFloorState } from "../../pages/Table_Management/Types/chairs";
import { WAITER_LIVE_TABLES_KEY } from "../../pages/Waiter/waiterApi";
import {
  fetchOpenTableOrders,
  syncWaiterPaymentSelection,
} from "../../pages/Waiter/Services/WaiterTabletApi";
import type { PaymentSettlementMode } from "../../pages/Waiter/Types/waiterTablet.types";
import { WaiterTabletPaymentPanel } from "../../pages/Waiter/Components/WaiterTabletPaymentPanel";
import { DASHBOARD_QUERY_KEY } from "../../queryClient";
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";
import { recordPayment } from "../../pages/Table_Management/Components/Billing/orderApi";
import {
  formatInr,
  formatIstDate,
  formatIstDateTime,
  formatIstTime,
  resolveOrderRefundSummary,
  type BackendOrderStatus,
  type BackendPaymentStatus,
  type OrderView,
} from "../../pages/Table_Management/Types/Orders";
import { Receipt } from "../PopupModal/Receipt";
import { printReceiptElement } from "../PopupModal/printReceiptHtml";
import {
  getOrderDetailQueryKey,
  getOrdersErrorMessage,
  useOrderDetail,
} from "../../pages/Table_Management/Components/Dashboard/useOrders";
import { Button } from "../Buttons/Button";
import { StaffChairSplitStatusCard } from "./StaffChairSplitStatusCard";

interface DashboardOrderDrawerProps {
  orderId: string | null;
  sessionOrders?: OrderView[] | null;
  chairCode?: string | null;
  chairFloorState?: ChairFloorState | null;
  chairBalanceDue?: number | null;
  isOpen: boolean;
  onClose: () => void;
  onCancelClick?: (order: OrderView) => void;
  onSettled?: () => void;
  onVacated?: () => void;
}

function getDrawerStatusStyles(status: BackendOrderStatus) {
  switch (status) {
    case "COMPLETED":
      return {
        label: "Completed",
        badge: "bg-[#EEF3E8] border-[#3F6B3A]/25 text-[#3F6B3A]",
        dot: "bg-[#3F6B3A]",
      };
    case "OPEN":
      return {
        label: "Open",
        badge: "bg-[#FAF3E6] border-[#8B5E3C]/25 text-[#8B5E3C]",
        dot: "bg-[#8B5E3C]",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        badge: "bg-[#FDF1E1] border-[#B91C1C]/25 text-[#B91C1C]",
        dot: "bg-[#B91C1C]",
      };
  }
}

function getPaymentLabel(paymentStatus: BackendPaymentStatus) {
  switch (paymentStatus) {
    case "PAID":
      return { label: "Paid", color: "#3F6B3A" };
    case "PARTIAL":
      return { label: "Partial", color: "#8B5E3C" };
    case "UNPAID":
      return { label: "Unpaid", color: "#B91C1C" };
  }
}

const PAYMENT_METHOD_BADGE: Record<
  PaymentMethod,
  { label: PaymentMethod; container: string; dot: string }
> = {
  CASH: {
    label: "CASH",
    container: "bg-[#FAF3E6] border-[#D9CDB8] text-[#5C3D26]",
    dot: "#A68B75",
  },
  UPI: {
    label: "UPI",
    container: "bg-[#EEF3E8] border-[#3F6B3A]/25 text-[#3F6B3A]",
    dot: "#5C3D26",
  },
  CARD: {
    label: "CARD",
    container: "bg-[#F5EEE0] border-[#8B5E3C]/30 text-[#8B5E3C]",
    dot: "#8B5E3C",
  },
};

function resolveDrawerPaymentMethod(raw?: string | null): PaymentMethod | null {
  if (typeof raw !== "string") return null;
  const parsed = PaymentMethodSchema.safeParse(raw.trim().toUpperCase());
  return parsed.success ? parsed.data : null;
}

export function DashboardOrderDrawer({
  orderId,
  sessionOrders = null,
  chairCode,
  chairFloorState = null,
  chairBalanceDue = null,
  isOpen,
  onClose,
  onCancelClick,
  onSettled,
  onVacated,
}: DashboardOrderDrawerProps) {
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [drawerView, setDrawerView] = useState<"details" | "payment">("details");
  const [detailsTab, setDetailsTab] = useState<"details" | "split">("details");
  const [selectedSessionOrderId, setSelectedSessionOrderId] = useState<string | null>(null);

  const userRole = useAuthStore((state) => state.user?.role);
  const normalizedRole = userRole?.trim().toUpperCase();
  const isManager =
    normalizedRole === "MANAGER" || normalizedRole === "ROLE_MANAGER";
  const isWaiter =
    normalizedRole === "WAITER" || normalizedRole === "ROLE_WAITER";
  const canVacateRole = isManager || isWaiter;
  const isOnline = useNetworkStatus();
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const { hotelName, hotelAddress, hotelPhone, hotelGstin } = useHotelProfile();
  const printableReceiptRef = useRef<HTMLDivElement | null>(null);
  const hotelSettingsQuery = useQuery({
    queryKey: [...HOTEL_SETTINGS_KEY, tenantId],
    queryFn: ({ signal }) => getHotelSettings(tenantId!, signal),
    enabled: Boolean(tenantId && isManager && isOpen),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const detailQuery = useOrderDetail(orderId, isOpen);
  const fetchedOrder = detailQuery.data;
  const hasSessionRounds = Boolean(sessionOrders && sessionOrders.length > 1);
  const selectedRoundOrder =
    hasSessionRounds && selectedSessionOrderId
      ? sessionOrders!.find((o) => o.id === selectedSessionOrderId)
      : undefined;
  const isCombinedSession = hasSessionRounds && !selectedRoundOrder;
  const nonCancelledSessionOrders = hasSessionRounds
    ? sessionOrders!.filter((o) => o.status !== "CANCELLED")
    : [];
  const effectiveSessionOrders = hasSessionRounds
    ? nonCancelledSessionOrders.length > 0
      ? nonCancelledSessionOrders
      : sessionOrders!
    : [];
  const combinedSessionGrandTotal = hasSessionRounds
    ? Number(
        effectiveSessionOrders
          .reduce((sum, o) => sum + o.grandTotal, 0)
          .toFixed(2),
      )
    : 0;
  const sessionFeedbackOrder = hasSessionRounds
    ? sessionOrders!.find((o) => Boolean(o.feedbackRating))
    : undefined;
  const order: OrderView | undefined = selectedRoundOrder
    ? {
        ...selectedRoundOrder,
        feedbackRating:
          selectedRoundOrder.feedbackRating ?? sessionFeedbackOrder?.feedbackRating,
        feedbackTags:
          selectedRoundOrder.feedbackTags && selectedRoundOrder.feedbackTags.length > 0
            ? selectedRoundOrder.feedbackTags
            : sessionFeedbackOrder?.feedbackTags,
        feedbackCreatedAt:
          selectedRoundOrder.feedbackCreatedAt ?? sessionFeedbackOrder?.feedbackCreatedAt,
      }
    : isCombinedSession && effectiveSessionOrders.length > 0
      ? {
          ...effectiveSessionOrders[0],
          customerName:
            effectiveSessionOrders.map((o) => o.customerName?.trim()).find(Boolean) ??
            null,
          orderNumber: `${effectiveSessionOrders[0].chairCode || effectiveSessionOrders[0].tableCode || "Session"} (${effectiveSessionOrders.length} ${effectiveSessionOrders.length === 1 ? "order" : "orders"})`,
          subtotal: Number(
            effectiveSessionOrders.reduce((sum, o) => sum + o.subtotal, 0).toFixed(2),
          ),
          discountTotal: Number(
            effectiveSessionOrders.reduce((sum, o) => sum + o.discountTotal, 0).toFixed(2),
          ),
          taxTotal: Number(
            effectiveSessionOrders.reduce((sum, o) => sum + o.taxTotal, 0).toFixed(2),
          ),
          grandTotal: combinedSessionGrandTotal,
          paidAmount: Number(
            effectiveSessionOrders.reduce((sum, o) => sum + (o.paidAmount ?? 0), 0).toFixed(2),
          ),
          balanceDue: Number(
            effectiveSessionOrders.reduce((sum, o) => sum + (o.balanceDue ?? 0), 0).toFixed(2),
          ),
          items: effectiveSessionOrders.flatMap((o) => o.items),
          feedbackRating:
            effectiveSessionOrders[0].feedbackRating ?? sessionFeedbackOrder?.feedbackRating,
          feedbackTags:
            effectiveSessionOrders[0].feedbackTags && effectiveSessionOrders[0].feedbackTags.length > 0
              ? effectiveSessionOrders[0].feedbackTags
              : sessionFeedbackOrder?.feedbackTags,
          feedbackCreatedAt:
            effectiveSessionOrders[0].feedbackCreatedAt ?? sessionFeedbackOrder?.feedbackCreatedAt,
        }
      : fetchedOrder;
  const shouldRender = isOpen || rendered;
  const isDineInOrder = Boolean(
    chairCode || order?.chairCode || order?.tableCode,
  );
  const targetChairCode = (chairCode ?? order?.chairCode ?? "").trim();
  const shouldLoadChairOrders =
    isOpen &&
    Boolean(targetChairCode) &&
    order?.status !== "CANCELLED" &&
    (Boolean(chairCode) || order?.status === "OPEN");
  const chairOrdersQuery = useQuery({
    queryKey: ["drawer-chair-orders", targetChairCode],
    queryFn: ({ signal }) => fetchOpenTableOrders(targetChairCode, signal),
    enabled: shouldLoadChairOrders,
    staleTime: 4_000,
    refetchInterval: shouldLoadChairOrders ? 5_000 : false,
  });

  const primaryReceiptOrderId = order?.id ?? orderId ?? null;
  const isOrderPaidOrPartial =
    order?.paymentStatus === "PAID" || order?.paymentStatus === "PARTIAL";
  const orderReceiptQuery = useQuery({
    queryKey: ["pos", "order-receipt", primaryReceiptOrderId],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<{
        receiptNumber?: string;
        paymentMethod?: string | null;
        settledBy?: string | null;
        snapshot?: {
          settledBy?: string | null;
          billNumber?: string | null;
          orderType?: string | null;
          chairCode?: string | null;
          receiptDetails?: Record<string, unknown>;
        };
      }>(`/orders/${encodeURIComponent(primaryReceiptOrderId!)}/receipt`, {
        signal,
      });
      return res.data;
    },
    enabled: Boolean(isOpen && primaryReceiptOrderId && isOrderPaidOrPartial),
    retry: false,
    staleTime: 60_000,
  });

  const drawerOrders: OrderView[] = (() => {
    if (!order && (!shouldLoadChairOrders || !chairOrdersQuery.data?.length)) {
      return [];
    }
    if (order?.status === "CANCELLED") {
      return [order];
    }
    const openChairOrders = shouldLoadChairOrders
      ? chairOrdersQuery.data ?? []
      : [];
    if (
      openChairOrders.length > 0 &&
      (!order ||
        order.status === "OPEN" ||
        openChairOrders.some((entry) => entry.id === order.id))
    ) {
      const merged = new Map<string, OrderView>();
      for (const chairOrd of openChairOrders) {
        if (order && chairOrd.id === order.id) {
          merged.set(chairOrd.id, {
            ...order,
            ...chairOrd,
            feedbackRating: chairOrd.feedbackRating ?? order.feedbackRating,
            feedbackTags:
              chairOrd.feedbackTags && chairOrd.feedbackTags.length > 0
                ? chairOrd.feedbackTags
                : order.feedbackTags,
            feedbackCreatedAt:
              chairOrd.feedbackCreatedAt ?? order.feedbackCreatedAt,
          });
        } else {
          merged.set(chairOrd.id, chairOrd);
        }
      }
      if (order && order.status === "OPEN" && !merged.has(order.id)) {
        merged.set(order.id, order);
      }
      return Array.from(merged.values());
    }
    return order ? [order] : [];
  })();

  const resolvedFeedback = order?.feedbackRating
    ? {
        feedbackRating: order.feedbackRating,
        feedbackTags: order.feedbackTags,
        feedbackCreatedAt: order.feedbackCreatedAt,
      }
    : (() => {
        const donor =
          sessionOrders?.find((o) => Boolean(o.feedbackRating)) ??
          drawerOrders.find((o) => Boolean(o.feedbackRating));
        return {
          feedbackRating: donor?.feedbackRating ?? null,
          feedbackTags: donor?.feedbackTags ?? [],
          feedbackCreatedAt: donor?.feedbackCreatedAt ?? null,
        };
      })();

  const hasMultipleChairOrders = drawerOrders.length > 1;
  const nonCancelledDrawerOrders = drawerOrders.filter(
    (ord) => ord.status !== "CANCELLED",
  );
  const unpaidDrawerOrders = nonCancelledDrawerOrders.filter(
    (ord) => ord.status === "OPEN" && ord.paymentStatus !== "PAID",
  );
  const summaryOrders =
    unpaidDrawerOrders.length > 0 ? unpaidDrawerOrders : nonCancelledDrawerOrders;
  const liveChairsQuery = useQuery({
    queryKey: LIVE_CHAIRS_KEY,
    queryFn: ({ signal }) => getLiveChairs(signal),
    enabled: isOpen && Boolean(targetChairCode) && chairFloorState === null,
    staleTime: 10_000,
  });
  const resolvedSplitOrderId = order?.id ?? orderId ?? undefined;
  const chairSplitQuery = useQuery({
    queryKey: [
      ...CHAIR_SPLIT_SESSION_KEY,
      targetChairCode ?? "",
      resolvedSplitOrderId ?? "live",
      "drawer",
    ],
    queryFn: ({ signal }) =>
      getChairSplitSession(targetChairCode!, signal, resolvedSplitOrderId),
    enabled: isOpen && Boolean(targetChairCode),
    staleTime: 10_000,
    retry: false,
  });
  const matchedLiveChair = targetChairCode
    ? liveChairsQuery.data?.find((c) => c.chairCode === targetChairCode)
    : undefined;
  const isServedAndPaid =
    Boolean(order) &&
    order?.paymentStatus === "PAID" &&
    order?.kitchenStatus?.toUpperCase() === "SERVED";
  const isTakeawayStartedPrep =
    Boolean(order) &&
    !isDineInOrder &&
    ["PREPARING", "READY", "SERVED"].includes(
      order?.kitchenStatus?.trim().toUpperCase() ?? "",
    );
  const isChairVacatedForOrder = Boolean(
    order?.vacatedAt ||
      (targetChairCode &&
        order?.status === "COMPLETED" &&
        isServedAndPaid &&
        liveChairsQuery.isSuccess &&
        matchedLiveChair &&
        matchedLiveChair.activeOrderId !== order?.id),
  );
  const canShowCancelOrder =
    Boolean(order) &&
    isManager &&
    !chairCode &&
    !isCombinedSession &&
    order?.status !== "CANCELLED" &&
    !isServedAndPaid &&
    !isTakeawayStartedPrep &&
    !isChairVacatedForOrder;
  const effectiveChairFloorState =
    chairFloorState ?? matchedLiveChair?.floorState ?? null;
  const effectiveChairBalanceDue =
    chairBalanceDue ?? matchedLiveChair?.balanceDue ?? null;
  const isOrderServedState = (ord: OrderView) =>
    ord.kitchenStatus?.toUpperCase() === "SERVED";
  const isServed =
    drawerOrders.length > 0
      ? drawerOrders.every(isOrderServedState)
      : order?.kitchenStatus?.toUpperCase() === "SERVED";
  const firstUnservedStatus =
    drawerOrders
      .find((ord) => !isOrderServedState(ord) && ord.status !== "CANCELLED")
      ?.kitchenStatus?.toUpperCase() ??
    (effectiveChairFloorState === "READY"
      ? "READY"
      : effectiveChairFloorState === "COOKING"
        ? "QUEUED"
        : order?.kitchenStatus?.toUpperCase() ?? "QUEUED");
  const isChairStillKitchenActive =
    Boolean(targetChairCode) &&
    (effectiveChairFloorState === "COOKING" ||
      effectiveChairFloorState === "READY");
  const canCollectPayment =
    Boolean(order) &&
    unpaidDrawerOrders.length > 0 &&
    (!isDineInOrder || (isServed && !isChairStillKitchenActive));
  const chairMatchesOrder =
    !matchedLiveChair?.activeOrderId ||
    !order?.id ||
    matchedLiveChair.activeOrderId === order.id;
  const canVacatePaidChair =
    canVacateRole &&
    Boolean(targetChairCode) &&
    order?.paymentStatus === "PAID" &&
    isServed &&
    unpaidDrawerOrders.length === 0 &&
    effectiveChairFloorState === "VACATE_PENDING" &&
    chairMatchesOrder;
  const canVacateCancelledChair =
    canVacateRole &&
    Boolean(targetChairCode) &&
    order?.status === "CANCELLED" &&
    !order?.vacatedAt &&
    unpaidDrawerOrders.length === 0 &&
    !isChairStillKitchenActive &&
    (effectiveChairFloorState === null ||
      effectiveChairFloorState === "FREE" ||
      chairMatchesOrder);
  const canVacateChair = canVacatePaidChair || canVacateCancelledChair;
  const hasOtherChairBalanceDue =
    Boolean(targetChairCode) &&
    order?.paymentStatus === "PAID" &&
    isServed &&
    unpaidDrawerOrders.length === 0 &&
    effectiveChairFloorState !== null &&
    effectiveChairFloorState !== "FREE" &&
    effectiveChairFloorState !== "VACATE_PENDING" &&
    (chairFloorState !== null || chairMatchesOrder);

  const [paymentMode, setPaymentMode] = useState<PaymentSettlementMode>("UPI");
  const [cashTendered, setCashTendered] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [liveUpiUri, setLiveUpiUri] = useState<string | null>(null);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [vacateError, setVacateError] = useState<string | null>(null);
  const vacateMutation = useMutation({
    mutationFn: async () => {
      if (!targetChairCode) throw new Error("Chair code missing.");
      return vacateChair(targetChairCode);
    },
    onSuccess: async () => {
      setVacateError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["pos", "orders"] }),
        queryClient.invalidateQueries({ queryKey: ["waiter", "cancelled-orders"] }),
        ...(order?.id
          ? [queryClient.invalidateQueries({ queryKey: getOrderDetailQueryKey(tenantId, order.id) })]
          : []),
      ]);
      onVacated?.();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)?.message;
        if (typeof msg === "string" && msg.trim()) {
          setVacateError(msg);
          return;
        }
      }
      setVacateError(
        err instanceof Error ? err.message : "Failed to vacate chair.",
      );
    },
  });

  const [showWriteOffBox, setShowWriteOffBox] = useState(false);
  const [writeOffReason, setWriteOffReason] = useState("");
  const [writeOffError, setWriteOffError] = useState<string | null>(null);
  const writeOffMutation = useMutation({
    mutationFn: async () => {
      if (!targetChairCode) throw new Error("Chair code missing.");
      const cleanReason = writeOffReason.trim();
      if (!cleanReason) throw new Error("Please enter a write-off reason.");
      return settleChairRemainingBalance(targetChairCode, {
        writeOff: true,
        reason: cleanReason,
      });
    },
    onSuccess: async () => {
      setWriteOffError(null);
      setShowWriteOffBox(false);
      setWriteOffReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["pos", "orders"] }),
        ...(targetChairCode
          ? [queryClient.invalidateQueries({ queryKey: ["drawer-chair-orders", targetChairCode] })]
          : []),
        ...(order?.id
          ? [queryClient.invalidateQueries({ queryKey: getOrderDetailQueryKey(tenantId, order.id) })]
          : []),
      ]);
      onSettled?.();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)?.message;
        if (typeof msg === "string" && msg.trim()) {
          setWriteOffError(msg);
          return;
        }
      }
      setWriteOffError(
        err instanceof Error ? err.message : "Failed to write off balance.",
      );
    },
  });

  const settleIdempotencyRef = useRef<Map<string, string>>(new Map());
  const summarySubtotal = Number(
    summaryOrders.reduce((sum, ord) => sum + ord.subtotal, 0).toFixed(2),
  );
  const summaryDiscountTotal = Number(
    summaryOrders.reduce((sum, ord) => sum + ord.discountTotal, 0).toFixed(2),
  );
  const summaryTaxTotal = Number(
    summaryOrders.reduce((sum, ord) => sum + ord.taxTotal, 0).toFixed(2),
  );
  const summaryGrandTotal = Number(
    summaryOrders.reduce((sum, ord) => sum + ord.grandTotal, 0).toFixed(2),
  );
  const summaryPaidAmount = Number(
    summaryOrders.reduce((sum, ord) => sum + (ord.paidAmount ?? 0), 0).toFixed(2),
  );
  const balanceDue =
    summaryOrders.length > 0
      ? Math.max(
          0,
          Number(
            summaryOrders
              .reduce(
                (sum, ord) =>
                  sum +
                  Math.max(0, ord.balanceDue ?? ord.grandTotal - (ord.paidAmount ?? 0)),
                0,
              )
              .toFixed(2),
          ),
        )
      : 0;
  const parsedCashTendered = Number.parseFloat(cashTendered);
  const cashTenderedAmount = Number.isFinite(parsedCashTendered)
    ? parsedCashTendered
    : 0;
  const cashShort =
    paymentMode === "CASH" && cashTenderedAmount < balanceDue
      ? Number((balanceDue - cashTenderedAmount).toFixed(2))
      : 0;
  const cashChange =
    paymentMode === "CASH" && cashTenderedAmount > balanceDue
      ? Number((cashTenderedAmount - balanceDue).toFixed(2))
      : 0;

  const syncPaymentSelection = (
    targetOrderIds: string[],
    mode: PaymentSettlementMode | "NONE",
  ) => {
    const cleanIds = targetOrderIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;
    void syncWaiterPaymentSelection(cleanIds, mode).then((result) => {
      if (mode === "UPI" && result?.upiUri) {
        setLiveUpiUri(result.upiUri);
      } else if (mode !== "UPI") {
        setLiveUpiUri(null);
      }
    });
  };

  const resetPaymentState = () => {
    setDrawerView("details");
    setDetailsTab("details");
    setSelectedSessionOrderId(null);
    setPaymentMode("UPI");
    setCashTendered("");
    setPaymentRef("");
    setLiveUpiUri(null);
    setSettleError(null);
  };

  const handleCloseDrawer = () => {
    if (drawerView === "payment") {
      const activeIds =
        unpaidDrawerOrders.length > 0
          ? unpaidDrawerOrders.map((ord) => ord.id)
          : order?.id
            ? [order.id]
            : [];
      syncPaymentSelection(activeIds, "NONE");
    }
    resetPaymentState();
    onClose();
  };

  const settleMutation = useMutation({
    mutationFn: async (targets: OrderView[]) => {
      const trimmedRef = paymentRef.trim() || undefined;
      const payableTargets = targets.filter((target) => {
        const due = Math.max(
          0,
          Number(
            (target.balanceDue ?? target.grandTotal - (target.paidAmount ?? 0)).toFixed(2),
          ),
        );
        return due > 0;
      });
      const results = [];
      for (const target of payableTargets) {
        const amountToCollect = Math.max(
          0,
          Number(
            (target.balanceDue ?? target.grandTotal - (target.paidAmount ?? 0)).toFixed(2),
          ),
        );
        const signature = `${target.id}:${paymentMode}:${amountToCollect}:${trimmedRef ?? ""}`;
        let key = settleIdempotencyRef.current.get(signature);
        if (!key) {
          key =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `drawer-settle-${target.id}-${Date.now()}`;
          settleIdempotencyRef.current.set(signature, key);
        }
        const paid = await recordPayment(
          target.id,
          paymentMode,
          key,
          amountToCollect,
          trimmedRef,
        );
        results.push(paid);
      }
      return results;
    },
    onSuccess: (_res, targets) => {
      settleIdempotencyRef.current.clear();
      resetPaymentState();
      const tenantKey = tenantId ?? "anonymous";
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey],
      });
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantKey],
      });
      for (const target of targets) {
        void queryClient.invalidateQueries({
          queryKey: getOrderDetailQueryKey(tenantId, target.id),
        });
      }
      if (targetChairCode) {
        void queryClient.invalidateQueries({
          queryKey: ["drawer-chair-orders", targetChairCode],
        });
      }
      void queryClient.invalidateQueries({
        queryKey: ["pos", "live-tables"],
      });
      void queryClient.invalidateQueries({
        queryKey: LIVE_CHAIRS_KEY,
      });
      void queryClient.invalidateQueries({
        queryKey: WAITER_LIVE_TABLES_KEY,
      });
      onSettled?.();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)?.message;
        setSettleError(
          typeof msg === "string" && msg.trim()
            ? msg
            : "Payment settlement failed.",
        );
        return;
      }
      setSettleError(err instanceof Error ? err.message : "Payment settlement failed.");
    },
  });

  const handleCancelClick = () => {
    if (
      !order ||
      !isManager ||
      !isOnline ||
      order.status === "CANCELLED" ||
      isTakeawayStartedPrep
    ) {
      return;
    }
    onCancelClick?.(order);
  };

  useEffect(() => {
    let animTimer: ReturnType<typeof setTimeout>;
    let closeTimer: ReturnType<typeof setTimeout>;

    if (isOpen) {
      animTimer = setTimeout(() => {
        setRendered(true);
        setVisible(true);
      }, 10);
    } else {
      animTimer = setTimeout(() => setVisible(false), 0);
      closeTimer = setTimeout(() => setRendered(false), 300);
    }

    return () => {
      clearTimeout(animTimer);
      clearTimeout(closeTimer);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!shouldRender) return null;

  const statusStyle = order ? getDrawerStatusStyles(order.status) : null;
  const paymentStyle = order ? getPaymentLabel(order.paymentStatus) : null;

  const paymentMethod = order
    ? resolveDrawerPaymentMethod(order.paymentMethod)
    : null;
  const methodBadge = paymentMethod
    ? PAYMENT_METHOD_BADGE[paymentMethod]
    : null;
  const hasCashTendered =
    paymentMethod === "CASH" &&
    typeof order?.cashTendered === "number" &&
    Number.isFinite(order.cashTendered);
  const hasChangeDue =
    paymentMethod === "CASH" &&
    typeof order?.changeDue === "number" &&
    Number.isFinite(order.changeDue);
  const rawReceiptOrders =
    drawerOrders.length > 1
      ? drawerOrders
      : isCombinedSession && sessionOrders && sessionOrders.length > 0
        ? sessionOrders
        : drawerOrders.length > 0
          ? drawerOrders
          : order
            ? [order]
            : [];
  const activeReceiptOrders = rawReceiptOrders.filter(
    (ord) => ord.status !== "CANCELLED",
  );
  const receiptOrders =
    activeReceiptOrders.length > 0 ? activeReceiptOrders : rawReceiptOrders;
  const receiptPrimaryOrder = receiptOrders[0] ?? order;
  const receiptOrderNumbers = receiptOrders.map((ord) => ord.orderNumber);
  const fallbackReceiptOrderNumber = (
    receiptPrimaryOrder?.orderNumber ?? order?.orderNumber ?? ""
  ).trim();
  const cleanCoreReceiptOrder = fallbackReceiptOrderNumber.replace(/^ORD-/, "");
  const receiptDetailsSnapshot =
    orderReceiptQuery.data?.snapshot?.receiptDetails ?? {};
  const readSnapshotDetail = (key: string): string => {
    const raw = receiptDetailsSnapshot[key];
    return typeof raw === "string" ? raw.trim() : "";
  };
  const resolvedReceiptNumber =
    orderReceiptQuery.data?.receiptNumber?.trim() ||
    (cleanCoreReceiptOrder ? `RCP-${cleanCoreReceiptOrder}` : undefined);
  const resolvedSettledBy =
    orderReceiptQuery.data?.settledBy?.trim() ||
    orderReceiptQuery.data?.snapshot?.settledBy?.trim() ||
    readSnapshotDetail("settledBy") ||
    undefined;
  const resolvedSnapshotBillNo =
    orderReceiptQuery.data?.snapshot?.billNumber?.trim() ||
    readSnapshotDetail("billNumber");
  const resolvedBillNumber =
    resolvedSnapshotBillNo && resolvedSnapshotBillNo !== resolvedReceiptNumber
      ? resolvedSnapshotBillNo
      : cleanCoreReceiptOrder
        ? `BILL-${cleanCoreReceiptOrder}`
        : order?.orderNumber;
  const receiptSubtotal = Number(
    receiptOrders.reduce((sum, ord) => sum + ord.subtotal, 0).toFixed(2),
  );
  const receiptDiscount = Number(
    receiptOrders.reduce((sum, ord) => sum + ord.discountTotal, 0).toFixed(2),
  );
  const receiptTax = Number(
    receiptOrders.reduce((sum, ord) => sum + ord.taxTotal, 0).toFixed(2),
  );
  const receiptGrandTotal = Number(
    receiptOrders.reduce((sum, ord) => sum + ord.grandTotal, 0).toFixed(2),
  );
  const rawReceiptCgst = Number(
    receiptOrders
      .reduce(
        (sum, ord) =>
          sum + ord.items.reduce((itemSum, item) => itemSum + item.cgst, 0),
        0,
      )
      .toFixed(2),
  );
  const rawReceiptSgst = Number(
    receiptOrders
      .reduce(
        (sum, ord) =>
          sum + ord.items.reduce((itemSum, item) => itemSum + item.sgst, 0),
        0,
      )
      .toFixed(2),
  );
  const receiptVat = Number(
    receiptOrders
      .reduce(
        (sum, ord) =>
          sum + ord.items.reduce((itemSum, item) => itemSum + item.vat, 0),
        0,
      )
      .toFixed(2),
  );
  const receiptCgst =
    rawReceiptCgst === 0 && rawReceiptSgst === 0 && receiptVat === 0 && receiptTax > 0
      ? Number((receiptTax / 2).toFixed(2))
      : rawReceiptCgst;
  const receiptSgst =
    rawReceiptCgst === 0 && rawReceiptSgst === 0 && receiptVat === 0 && receiptTax > 0
      ? Number((receiptTax - receiptCgst).toFixed(2))
      : rawReceiptSgst;
  const receiptMethods = Array.from(
    new Set(
      receiptOrders
        .map((ord) => resolveDrawerPaymentMethod(ord.paymentMethod))
        .filter((m): m is PaymentMethod => Boolean(m)),
    ),
  );
  const resolvedReceiptPaymentMethod =
    receiptMethods.length > 1
      ? "MIXED"
      : receiptMethods[0] ??
        paymentMethod ??
        orderReceiptQuery.data?.paymentMethod?.trim() ??
        order?.paymentStatus ??
        "UNPAID";
  const allReceiptOrdersPaid =
    receiptOrders.length > 0 &&
    receiptOrders.every((ord) => ord.paymentStatus === "PAID");
  const anyReceiptOrderPaidOrPartial = receiptOrders.some(
    (ord) => ord.paymentStatus === "PAID" || ord.paymentStatus === "PARTIAL",
  );
  const receiptPaymentStatusLabel = allReceiptOrdersPaid
    ? "Paid"
    : anyReceiptOrderPaidOrPartial
      ? "Partial"
      : paymentStyle?.label ?? "Unpaid";
  const cashReceiptOrders = receiptOrders.filter(
    (ord) =>
      resolveDrawerPaymentMethod(ord.paymentMethod) === "CASH" &&
      typeof ord.cashTendered === "number" &&
      Number.isFinite(ord.cashTendered),
  );
  const hasReceiptCashTendered = cashReceiptOrders.length > 0;
  const receiptCashTendered = hasReceiptCashTendered
    ? Number(
        cashReceiptOrders
          .reduce((sum, ord) => sum + (ord.cashTendered ?? 0), 0)
          .toFixed(2),
      )
    : undefined;
  const changeReceiptOrders = receiptOrders.filter(
    (ord) =>
      resolveDrawerPaymentMethod(ord.paymentMethod) === "CASH" &&
      typeof ord.changeDue === "number" &&
      Number.isFinite(ord.changeDue),
  );
  const receiptChangeDue =
    changeReceiptOrders.length > 0
      ? Number(
          changeReceiptOrders
            .reduce((sum, ord) => sum + (ord.changeDue ?? 0), 0)
            .toFixed(2),
        )
      : undefined;
  const resolvedReceiptTxnId =
    readSnapshotDetail("transactionId") ||
    readSnapshotDetail("paymentReference") ||
    undefined;
  const settledSplitShares = (chairSplitQuery.data?.shares ?? []).filter(
    (s) => s.status === "CAPTURED" || s.status === "CASH_CONFIRMED",
  );
  const splitPaidSharesSummary =
    settledSplitShares.length > 0
      ? settledSplitShares.map((s) => ({
          label: `Share ${s.shareIndex}/${s.totalShares}`,
          method: s.method,
          amount: Number((s.amountPaise / 100).toFixed(2)),
        }))
      : undefined;
  const drawerPaidAmount = Math.max(
    summaryPaidAmount,
    chairSplitQuery.data && chairSplitQuery.data.paidPaise > 0
      ? Number((chairSplitQuery.data.paidPaise / 100).toFixed(2))
      : 0,
  );
  const drawerBalanceDue = Math.max(
    0,
    Number((summaryGrandTotal - drawerPaidAmount).toFixed(2)),
  );
  const receiptPaidAmount = Number(
    receiptOrders
      .reduce((sum, ord) => sum + (ord.paidAmount ?? 0), 0)
      .toFixed(2),
  );
  const effectiveReceiptPaidAmount =
    chairSplitQuery.data && chairSplitQuery.data.paidPaise > 0
      ? Math.max(
          receiptPaidAmount,
          Number((chairSplitQuery.data.paidPaise / 100).toFixed(2)),
        )
      : receiptPaidAmount;
  const effectiveReceiptBalanceDue = Math.max(
    0,
    Number((receiptGrandTotal - effectiveReceiptPaidAmount).toFixed(2)),
  );
  const handlePrintDrawerReceipt = () => {
    printReceiptElement(printableReceiptRef.current, {
      orderLabel: receiptPrimaryOrder?.orderNumber ?? order?.orderNumber ?? "Receipt",
      revealHiddenChildren: true,
    });
  };
  const totalCgst = summaryOrders.reduce(
    (sum, ord) =>
      sum + ord.items.reduce((itemSum, item) => itemSum + item.cgst, 0),
    0,
  );
  const totalSgst = summaryOrders.reduce(
    (sum, ord) =>
      sum + ord.items.reduce((itemSum, item) => itemSum + item.sgst, 0),
    0,
  );
  const totalVat = summaryOrders.reduce(
    (sum, ord) =>
      sum + ord.items.reduce((itemSum, item) => itemSum + item.vat, 0),
    0,
  );
  const combinedDrawerItems = drawerOrders.flatMap((ord) =>
    ord.items.map((item) => ({
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      orderSource: ord.orderSource,
      kitchenStatus: ord.kitchenStatus,
      item,
    })),
  );
  const paymentTargetOrders =
    unpaidDrawerOrders.length > 0
      ? unpaidDrawerOrders
      : order
        ? [order]
        : [];

  return (
    <div
      id="orderDrawerBackdrop"
      role={isOpen ? "dialog" : undefined}
      aria-modal={isOpen ? true : undefined}
      aria-labelledby="drawerOrderId"
      className="fixed inset-0 z-50 overflow-hidden print:static print:overflow-visible"
    >
      {order && (
        <div
          ref={printableReceiptRef}
          data-testid="drawer-print-receipt"
          className="hidden print:block print-receipt"
        >
          <Receipt
            business={{
              name: hotelName || "Grand Horizon",
              address: hotelAddress || readSnapshotDetail("address") || undefined,
              phone: hotelPhone || readSnapshotDetail("phone") || undefined,
              gstin: hotelGstin || readSnapshotDetail("gstin") || undefined,
              receiptHeader:
                hotelSettingsQuery.data?.receiptHeader?.trim() ||
                readSnapshotDetail("receiptHeader") ||
                undefined,
              receiptFooter:
                hotelSettingsQuery.data?.receiptFooter?.trim() ||
                readSnapshotDetail("receiptFooter") ||
                undefined,
            }}
            orderId={receiptPrimaryOrder?.orderNumber ?? order.orderNumber}
            billNumber={resolvedBillNumber}
            receiptNumber={resolvedReceiptNumber}
            orderNumbers={receiptOrderNumbers}
            date={formatIstDate(receiptPrimaryOrder?.createdAt ?? order.createdAt)}
            time={formatIstTime(receiptPrimaryOrder?.createdAt ?? order.createdAt)}
            items={receiptOrders.flatMap((ord) =>
              ord.items.map((item) => {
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
                const unitPrice =
                  item.quantity > 0
                    ? Number((preTaxAmount / item.quantity).toFixed(2))
                    : item.price;
                return {
                  name: item.name,
                  price: unitPrice,
                  quantity: item.quantity,
                };
              }),
            )}
            subtotal={receiptSubtotal}
            discount={receiptDiscount}
            taxRate={
              receiptSubtotal > 0
                ? Number(((receiptTax / receiptSubtotal) * 100).toFixed(2))
                : 5
            }
            tax={receiptTax}
            cgstAmount={receiptCgst}
            sgstAmount={receiptSgst}
            vatAmount={receiptVat}
            total={receiptGrandTotal}
            paidAmount={
              effectiveReceiptPaidAmount > 0 ? effectiveReceiptPaidAmount : undefined
            }
            balanceDue={effectiveReceiptBalanceDue}
            paidSharesSummary={splitPaidSharesSummary}
            paymentMethod={resolvedReceiptPaymentMethod}
            paymentStatusLabel={receiptPaymentStatusLabel}
            settledBy={resolvedSettledBy}
            transactionId={resolvedReceiptTxnId}
            cashCollected={receiptCashTendered}
            change={receiptChangeDue}
            orderTypeLabel={
              orderReceiptQuery.data?.snapshot?.orderType?.toUpperCase() === "TAKEAWAY" ||
              !(targetChairCode || order.tableCode)
                ? "Takeaway"
                : "Dine In"
            }
            chairCode={
              orderReceiptQuery.data?.snapshot?.orderType?.toUpperCase() === "TAKEAWAY"
                ? undefined
                : targetChairCode || order.tableCode || undefined
            }
          />
        </div>
      )}

      {/* Dimmed & subtle blur backdrop overlay */}
      <div
        id="orderDrawerOverlay"
        onClick={handleCloseDrawer}
        className={`no-print absolute inset-0 bg-[#3B2A1E]/45 backdrop-blur-[2px] transition-opacity duration-300 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      />

      <div className="no-print fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div
          id="orderDrawerPanel"
          className={`w-screen ${
            drawerView === "payment" ? "max-w-[560px]" : "max-w-[520px]"
          } h-full max-h-dvh min-h-0 overflow-hidden bg-[#FFFDF8] border-l border-[#E4D8C3] shadow-[-8px_0_30px_rgba(59,42,30,0.15)] flex flex-col justify-between transform transition-transform duration-300 ease-out ${
            visible ? "translate-x-0" : "translate-x-full"
          }`}
        >
          {drawerView === "payment" && order ? (
            <WaiterTabletPaymentPanel
              tableCode={targetChairCode || order.orderNumber}
              chairCodeForSplit={targetChairCode || undefined}
              allowWriteOff={isManager}
              onWriteOffSuccess={() => {
                void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEY });
                void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
                onSettled?.();
              }}
              paymentOrders={paymentTargetOrders}
              paymentTotal={balanceDue}
              paymentSubtotal={summarySubtotal}
              paymentDiscountTotal={summaryDiscountTotal}
              paymentTaxTotal={summaryTaxTotal}
              paymentPaidTotal={summaryPaidAmount}
              hasOutstandingOrders={balanceDue > 0}
              paymentMode={paymentMode}
              onPaymentModeChange={(mode) => {
                setPaymentMode(mode);
                setSettleError(null);
                syncPaymentSelection(
                  paymentTargetOrders.map((ord) => ord.id),
                  mode,
                );
              }}
              paymentRef={paymentRef}
              onPaymentRefChange={setPaymentRef}
              cashTendered={cashTendered}
              onCashTenderedChange={setCashTendered}
              cashShort={cashShort}
              cashChange={cashChange}
              upiQrUri={liveUpiUri}
              paymentError={settleError}
              isSubmitting={settleMutation.isPending}
              canConfirm={
                isOnline &&
                !settleMutation.isPending &&
                balanceDue > 0 &&
                (paymentMode !== "CASH" || cashShort === 0)
              }
              onBack={() => {
                syncPaymentSelection(
                  paymentTargetOrders.map((ord) => ord.id),
                  "NONE",
                );
                resetPaymentState();
              }}
              onConfirm={() => settleMutation.mutate(paymentTargetOrders)}
            />
          ) : (
          <>
          {/* Top Drawer Header */}
          <div className="shrink-0 px-6 py-5 border-b border-[#E4D8C3] bg-[#FFFDF8] z-20">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className="font-ticket-mono text-xl font-bold text-[#5C3D26] tracking-tight"
                    id="drawerOrderId"
                    style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    {order?.orderNumber ?? orderId ?? "Order"}
                  </span>
                    {statusStyle && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${statusStyle.badge}`}
                        id="drawerStatusBadge"
                      >
                        <span
                          id="drawerStatusDot"
                          className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`}
                        />
                        <span id="drawerStatusText">{statusStyle.label}</span>
                      </span>
                    )}
                    {order?.orderSource === "QR_CUSTOMER" && (
                      <span
                        data-testid="drawer-order-source-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded bg-[#EEF3E8] border border-[#3F6B3A]/25 text-[11px] font-bold uppercase text-[#3F6B3A]"
                      >
                        QR
                      </span>
                    )}
                    {order?.tableCode && (
                      <span
                        data-testid="drawer-table-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded bg-[#FAF3E6] border border-[#E4D8C3] text-[11px] font-bold text-[#5C3D26]"
                      >
                        {order.tableLabel ? `${order.tableCode} · ${order.tableLabel}` : order.tableCode}
                      </span>
                    )}
                </div>
                {order && (
                  <div className="flex items-center gap-2 text-xs text-[#7A6A5A] font-label-md">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px] text-[#8B5E3C]">
                        schedule
                      </span>
                      <span id="drawerDateTime">
                        {formatIstDateTime(order.createdAt)}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Close Button */}
              <button
                type="button"
                id="closeOrderDrawerBtn"
                onClick={handleCloseDrawer}
                aria-label="Close Order Detail Drawer"
                className="w-8 h-8 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3] text-[#7A6A5A] hover:text-[#3B2A1E] hover:bg-[#E4D8C3]/40 flex items-center justify-center transition-all cursor-pointer shadow-sm"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {order && paymentStyle && (
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#E4D8C3]/60 text-xs">
                <div className="p-2 rounded-lg bg-[#FAF3E6]/70 border border-[#E4D8C3]/70 flex flex-col">
                  <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider font-label-sm">
                    Payment
                  </span>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    {methodBadge && (
                      <span
                        id="drawerPaymentMethodBadge"
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold tracking-wide ${methodBadge.container}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: methodBadge.dot }}
                        />
                        {methodBadge.label}
                      </span>
                    )}
                    <span
                      id="drawerPaymentMode"
                      className="font-bold text-[#3B2A1E] truncate flex items-center gap-1"
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: paymentStyle.color }}
                      />
                      {paymentStyle.label}
                    </span>
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[#FAF3E6]/70 border border-[#E4D8C3]/70 flex flex-col">
                  <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider font-label-sm">
                    Updated (IST)
                  </span>
                  <span
                    id="drawerTerminal"
                    className="font-ticket-mono text-[11px] font-semibold text-[#3B2A1E] truncate mt-0.5"
                    style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  >
                    {formatIstDateTime(order.updatedAt)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#FAF3E6]/70 border border-[#E4D8C3]/70 flex flex-col col-span-3 sm:col-span-1">
                  <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider font-label-sm">
                    Order Number
                  </span>
                  {hasMultipleChairOrders ? (
                    <div
                      id="drawerCheckToken"
                      className="mt-1 flex flex-wrap gap-1"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      title={drawerOrders.map((ord) => ord.orderNumber).join(", ")}
                    >
                      {drawerOrders.map((ord) => (
                        <span
                          key={ord.id}
                          className="rounded border border-[#E4D8C3] bg-[#FFFDF8] px-1.5 py-0.5 text-[10.5px] font-bold text-[#8B5E3C] break-all"
                        >
                          {ord.orderNumber}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span
                      id="drawerCheckToken"
                      className="font-ticket-mono text-[11px] font-bold text-[#8B5E3C] break-all mt-0.5"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {order.orderNumber}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Scrollable Content Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden px-6 py-5 flex flex-col gap-5">
            {targetChairCode && order && (
              <div
                role="tablist"
                aria-label="Order details and split status"
                className="grid grid-cols-2 gap-1 rounded-xl border border-[#E4D8C3] bg-[#FAF3E6] p-1 shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  data-testid="drawer-tab-details"
                  aria-selected={detailsTab === "details"}
                  onClick={() => setDetailsTab("details")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    detailsTab === "details"
                      ? "bg-[#FFFDF8] text-[#3B2A1E] shadow-2xs"
                      : "text-[#7A6A5A] hover:text-[#3B2A1E]"
                  }`}
                >
                  Order Details
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="drawer-tab-split"
                  aria-selected={detailsTab === "split"}
                  onClick={() => setDetailsTab("split")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    detailsTab === "split"
                      ? "bg-[#FFFDF8] text-[#8B5E3C] shadow-2xs"
                      : "text-[#7A6A5A] hover:text-[#3B2A1E]"
                  }`}
                >
                  Split Status
                </button>
              </div>
            )}
            {detailsTab === "split" && targetChairCode ? (
              <StaffChairSplitStatusCard
                chairCode={targetChairCode}
                orderId={resolvedSplitOrderId}
                allowWriteOff={isManager}
                isOnline={isOnline}
                onWriteOffSuccess={() => {
                  void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEY });
                  void queryClient.invalidateQueries({ queryKey: LIVE_CHAIRS_KEY });
                  onSettled?.();
                }}
              />
            ) : detailQuery.isPending ? (
              <div className="flex flex-col gap-3 animate-pulse" id="drawerLoadingState">
                <div className="h-14 bg-[#FAF3E6] rounded-lg" />
                <div className="h-32 bg-[#FAF3E6] rounded-xl" />
                <div className="h-36 bg-[#FAF3E6] rounded-xl" />
              </div>
            ) : detailQuery.isError ? (
              <div
                id="drawerErrorState"
                className="p-6 bg-[#FAF3E6] border border-[#E4D8C3] rounded-xl text-center flex flex-col items-center gap-2"
              >
                <span className="material-symbols-outlined text-3xl text-[#B91C1C]">
                  error_outline
                </span>
                <p className="text-sm font-semibold text-[#B91C1C]">
                  {getOrdersErrorMessage(detailQuery.error)}
                </p>
                <button
                  type="button"
                  onClick={() => void detailQuery.refetch()}
                  className="px-4 py-1.5 bg-[#5C3D26] text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : order ? (
              <>
                {/* Staff & Cancel Reason Section */}
                <div className="flex items-center justify-between text-xs p-3 rounded-lg bg-[#FAF3E6] border border-[#E4D8C3]">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-[#5C3D26] text-[#FFFFFF] flex items-center justify-center font-bold text-xs">
                      <span className="material-symbols-outlined text-[16px]">
                        person
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider font-label-sm">
                        Captain / Cashier
                      </span>
                      <span id="drawerCashier" className="font-bold text-[#3B2A1E]">
                        {order.createdBy || "POS Staff"}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[#3F6B3A] font-semibold font-label-md">
                    <span className="w-2 h-2 rounded-full bg-[#3F6B3A]" />
                    <span>Persisted Ledger</span>
                  </div>
                </div>

                {/* Customer Details & Experience Feedback */}
                <section
                  data-testid="drawer-customer-feedback-section"
                  aria-label="Customer details and feedback"
                  className="p-3.5 rounded-xl bg-[#FAF3E6]/80 border border-[#E4D8C3] text-xs flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <span className="block text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider">
                        Customer Details
                      </span>
                      <span
                        data-testid="drawer-customer-name"
                        className="font-bold text-[#3B2A1E] text-xs"
                      >
                        {([order, ...drawerOrders, ...(sessionOrders ?? [])]
                          .map((entry) => entry?.customerName?.trim())
                          .find(Boolean) ??
                          null) ||
                          "Not provided"}
                        {order.customerPhone?.trim()
                          ? ` · ${order.customerPhone.trim()}`
                          : ""}
                      </span>
                    </div>
                    {(order.chairCode || order.tableCode) && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FFFDF8] border border-[#E4D8C3] text-[10.5px] font-bold text-[#5C3D26]">
                        {order.chairCode
                          ? `Chair ${order.chairCode}`
                          : `Table ${order.tableCode}`}
                      </span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-dashed border-[#E4D8C3] flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider">
                        Customer Feedback
                      </span>
                      {resolvedFeedback.feedbackCreatedAt && (
                        <span
                          className="font-ticket-mono text-[10px] text-[#7A6A5A]"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          {formatIstDateTime(resolvedFeedback.feedbackCreatedAt)}
                        </span>
                      )}
                    </div>

                    {resolvedFeedback.feedbackRating ? (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className="flex items-center gap-1"
                            aria-label={`Rated ${resolvedFeedback.feedbackRating} out of 5 stars`}
                          >
                            {[1, 2, 3, 4, 5].map((starVal) => {
                              const filled = starVal <= (resolvedFeedback.feedbackRating ?? 0);
                              return (
                                <Star
                                  key={starVal}
                                  size={14}
                                  className={
                                    filled
                                      ? "text-[#D97706] fill-[#D97706]"
                                      : "text-[#D9CDB8]"
                                  }
                                  aria-hidden="true"
                                />
                              );
                            })}
                          </div>
                          <span
                            data-testid="drawer-feedback-rating"
                            className="px-2 py-0.5 rounded-full bg-[#FEF6E7] border border-[#F3D9A4] text-[11px] font-extrabold text-[#92400E] font-mono"
                          >
                            {resolvedFeedback.feedbackRating} / 5
                          </span>
                        </div>

                        {resolvedFeedback.feedbackTags && resolvedFeedback.feedbackTags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {resolvedFeedback.feedbackTags.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-full bg-[#FFFDF8] border border-[#E4D8C3] text-[10.5px] font-semibold text-[#5C3D26]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p
                        data-testid="drawer-feedback-empty"
                        className="text-[11px] text-[#7A6A5A]"
                      >
                        No customer rating submitted yet.
                      </p>
                    )}
                  </div>
                </section>

                {order.status === "CANCELLED" && (
                  <section
                    data-testid="drawer-cancellation-section"
                    aria-label="Cancellation details"
                    className="p-3.5 rounded-lg bg-[#F3EFE8] border border-[#D9CDB8] text-xs text-[#3B2A1E] flex flex-col gap-1.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px] text-[#7A6A5A]">
                          cancel
                        </span>
                        Cancellation Reason
                      </span>
                      {order.cancelledAt && (
                        <span
                          className="font-ticket-mono text-[10px] text-[#7A6A5A]"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          {formatIstDateTime(order.cancelledAt)}
                        </span>
                      )}
                    </div>
                    <p
                      data-testid="drawer-cancellation-reason"
                      className="text-xs font-medium text-[#3B2A1E] whitespace-pre-wrap break-words"
                    >
                      {order.cancelReason?.trim() || "No cancellation reason provided."}
                    </p>
                    {(() => {
                      const refundSummary = resolveOrderRefundSummary(order);
                      const pillClasses =
                        refundSummary.kind === "refunded"
                          ? "bg-[#EAF3EA] text-[#2F5B2B] border-[#BBD6BB]"
                          : refundSummary.kind === "no-refund"
                            ? "bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]"
                            : "bg-[#FFFDF8] text-[#5E5042] border-[#D9CDB8]";
                      return (
                        <div className="mt-1 pt-2 border-t border-[#D9CDB8]/70 flex items-center justify-between gap-2">
                          <span className="text-[10px] uppercase font-bold text-[#7A6A5A] tracking-wider">
                            Refund Status
                          </span>
                          <span
                            data-testid="drawer-refund-status"
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${pillClasses}`}
                          >
                            {refundSummary.label}
                          </span>
                        </div>
                      );
                    })()}
                  </section>
                )}

                {hasSessionRounds && sessionOrders && (
                  <section
                    data-testid="drawer-session-rounds"
                    className="p-3.5 rounded-xl bg-[#FAF3E6]/75 border border-[#E4D8C3] flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#5C3D26]">
                        Session Rounds ({sessionOrders.length})
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        data-testid="drawer-session-combined-pill"
                        onClick={() => setSelectedSessionOrderId(null)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          isCombinedSession
                            ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                            : "bg-white border-[#D9CDB8] text-[#3B2A1E] hover:border-[#8B5E3C]"
                        }`}
                      >
                        Combined Bill · {formatInr(combinedSessionGrandTotal)}
                      </button>
                      {sessionOrders.map((round) => {
                        const isSelected = selectedSessionOrderId === round.id;
                        return (
                          <button
                            key={round.id}
                            type="button"
                            data-testid={`drawer-session-round-${round.id}`}
                            onClick={() => setSelectedSessionOrderId(round.id)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                                : "bg-white border-[#D9CDB8] text-[#3B2A1E] hover:border-[#8B5E3C]"
                            }`}
                          >
                            {round.orderNumber} · {formatInr(round.grandTotal)}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Itemized List Header */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <h4 className="font-title-md text-sm font-bold text-[#3B2A1E] uppercase tracking-wider font-label-sm flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px] text-[#8B5E3C]">
                        restaurant_menu
                      </span>
                      Ordered Items (
                      <span id="drawerItemCount">{combinedDrawerItems.length}</span>)
                    </h4>
                  </div>

                  {/* Items Table / Container */}
                  <div
                    className="border border-[#E4D8C3] rounded-xl overflow-hidden divide-y divide-[#E4D8C3]/70 bg-[#FFFDF8]"
                    id="drawerItemsList"
                  >
                    {(() => {
                      const groupedRows: Array<{
                        key: string;
                        lineOrderId: string;
                        lineOrderNumber: string;
                        lineOrderSource: typeof combinedDrawerItems[number]["orderSource"];
                        lineOrderKitchenStatus: typeof combinedDrawerItems[number]["kitchenStatus"];
                        name: string;
                        quantity: number;
                        price: number;
                        discount: number;
                        preTaxAmount: number;
                        addonCounts: Map<string, number>;
                      }> = [];
                      const byGroup = new Map<string, number>();

                      for (const entry of combinedDrawerItems) {
                        const preTaxAmount = Math.max(
                          0,
                          Number(
                            (
                              entry.item.lineTotal -
                              entry.item.cgst -
                              entry.item.sgst -
                              entry.item.vat +
                              entry.item.discount
                            ).toFixed(2),
                          ),
                        );
                        const groupKey = `${entry.orderId}::${entry.item.name.trim().toLowerCase()}`;
                        const existingIdx = byGroup.get(groupKey);
                        if (existingIdx === undefined) {
                          const addonCounts = new Map<string, number>();
                          for (const addon of entry.item.addons ?? []) {
                            const label = addon.trim();
                            if (label) addonCounts.set(label, (addonCounts.get(label) ?? 0) + entry.item.quantity);
                          }
                          byGroup.set(groupKey, groupedRows.length);
                          groupedRows.push({
                            key: `${entry.orderId}-${entry.item.id}`,
                            lineOrderId: entry.orderId,
                            lineOrderNumber: entry.orderNumber,
                            lineOrderSource: entry.orderSource,
                            lineOrderKitchenStatus: entry.kitchenStatus,
                            name: entry.item.name,
                            quantity: entry.item.quantity,
                            price: entry.item.price,
                            discount: entry.item.discount,
                            preTaxAmount,
                            addonCounts,
                          });
                        } else {
                          const target = groupedRows[existingIdx];
                          target.quantity += entry.item.quantity;
                          target.discount = Number((target.discount + entry.item.discount).toFixed(2));
                          target.preTaxAmount = Number((target.preTaxAmount + preTaxAmount).toFixed(2));
                          for (const addon of entry.item.addons ?? []) {
                            const label = addon.trim();
                            if (label) target.addonCounts.set(label, (target.addonCounts.get(label) ?? 0) + entry.item.quantity);
                          }
                        }
                      }

                      return groupedRows.map((row) => {
                        const formattedAddons = Array.from(row.addonCounts.entries()).map(
                          ([label, count]) =>
                            row.quantity > 1 && count < row.quantity
                              ? `${count}× ${label}`
                              : label,
                        );
                        return (
                      <div
                        key={row.key}
                        className="p-3.5 flex items-start justify-between gap-3 hover:bg-[#FAF3E6]/40 transition-colors"
                      >
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-xs text-[#3B2A1E]">
                              {row.name}
                            </span>
                            <span
                              className="px-1.5 py-0.2 rounded bg-[#FAF3E6] border border-[#E4D8C3] text-[10px] font-bold text-[#8B5E3C]"
                              style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                              ×{row.quantity}
                            </span>
                            {hasMultipleChairOrders && (
                              <span
                                className="px-1.5 py-0.2 rounded bg-[#EEF3E8] border border-[#3F6B3A]/20 text-[10px] font-semibold text-[#3F6B3A]"
                                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                              >
                                {row.lineOrderNumber}
                                {row.lineOrderSource === "WAITER" ? " · Waiter" : ""}
                                {row.lineOrderKitchenStatus ? ` · ${row.lineOrderKitchenStatus}` : ""}
                              </span>
                            )}
                          </div>
                          {formattedAddons.length > 0 && (
                            <span className="text-[11px] font-semibold text-[#8B5E3C]">
                              + {formattedAddons.join(", ")}
                            </span>
                          )}
                          <span
                            className="text-[10px] text-[#7A6A5A]"
                            style={{ fontFamily: "'JetBrains Mono', monospace" }}
                          >
                            Rate: {formatInr(row.price)} each
                            {row.discount > 0
                              ? ` • Discount: ${formatInr(row.discount)}`
                              : ""}
                          </span>
                        </div>
                        <div
                          className="text-right font-ticket-mono shrink-0"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          <span className="font-bold text-xs text-[#3B2A1E]">
                            {formatInr(row.preTaxAmount)}
                          </span>
                        </div>
                      </div>
                        );
                      });
                    })()}
                  </div>
                </div>

                {/* Financial Summary / Tax Breakdown Ledger */}
                <div className="px-4.5 py-3 rounded-xl bg-[#FAF3E6]/90 border border-[#E4D8C3] flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#7A6A5A] font-medium">
                      Subtotal (Net Items)
                    </span>
                    <span
                      className="font-ticket-mono font-bold text-[#3B2A1E]"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(summarySubtotal)}
                    </span>
                  </div>
                  {summaryDiscountTotal > 0 && (
                    <div className="flex items-center justify-between text-xs text-[#7A6A5A]">
                      <span>Discounts</span>
                      <span
                        className="font-ticket-mono text-[#3B2A1E]"
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      >
                        -{formatInr(summaryDiscountTotal)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs text-[#7A6A5A]">
                    <span>CGST</span>
                    <span
                      className="font-ticket-mono text-[#3B2A1E]"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(totalCgst)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#7A6A5A]">
                    <span>SGST</span>
                    <span
                      className="font-ticket-mono text-[#3B2A1E]"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(totalSgst)}
                    </span>
                  </div>
                  {totalVat > 0 && (
                    <div className="flex items-center justify-between text-xs text-[#7A6A5A]">
                      <span>VAT</span>
                      <span
                        className="font-ticket-mono text-[#3B2A1E]"
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      >
                        {formatInr(totalVat)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs text-[#7A6A5A]">
                    <span>Total Tax</span>
                    <span
                      className="font-ticket-mono text-[#3B2A1E]"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(summaryTaxTotal)}
                    </span>
                  </div>

                  {/* Highlighted Grand Total Box */}
                  <div className="pt-3 mt-1 border-t border-[#E4D8C3] flex items-center justify-between p-3 rounded-lg bg-[#FFFDF8] border border-[#8B5E3C]/30 shadow-sm">
                    <div className="flex flex-col">
                      <span className="text-xs uppercase font-bold text-[#5C3D26] tracking-wider">
                        {hasMultipleChairOrders
                          ? `Combined Chair Total (${summaryOrders.length} Orders)`
                          : "Grand Total (After Tax)"}
                      </span>
                      <span className="text-[11px] text-[#7A6A5A]">
                        Inclusive of all statutory levies
                      </span>
                    </div>
                    <span
                      className="font-ticket-mono text-2xl font-bold text-[#5C3D26]"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(summaryGrandTotal)}
                    </span>
                  </div>

                  {drawerPaidAmount > 0 && drawerBalanceDue > 0 && (
                    <div
                      data-testid="drawer-partial-payment-summary"
                      className="p-2.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex flex-col gap-1 text-xs tabular-nums"
                    >
                      <div className="flex items-center justify-between text-[#15803D] font-semibold">
                        <span>Paid So Far</span>
                        <span
                          className="font-ticket-mono"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          −{formatInr(drawerPaidAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#B45309] font-bold">
                        <span>Remaining Balance Due</span>
                        <span
                          className="font-ticket-mono"
                          style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        >
                          {formatInr(drawerBalanceDue)}
                        </span>
                      </div>
                    </div>
                  )}

                  {paymentMethod === "CASH" &&
                    (hasCashTendered || hasChangeDue) && (
                      <div className="pt-2 border-t border-dashed border-[#E4D8C3] flex flex-col gap-1.5 text-xs">
                        {hasCashTendered && (
                          <div className="flex items-center justify-between text-[#7A6A5A]">
                            <span>Cash Tendered</span>
                            <span
                              className="font-ticket-mono font-semibold text-[#3B2A1E]"
                              style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                              {formatInr(order.cashTendered!)}
                            </span>
                          </div>
                        )}
                        {hasChangeDue && (
                          <div className="flex items-center justify-between text-[#7A6A5A]">
                            <span>Change Due</span>
                            <span
                              className="font-ticket-mono font-semibold text-[#3B2A1E]"
                              style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                              {formatInr(order.changeDue!)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                </div>
              </>
            ) : null}
          </div>

          {/* Action Footer */}
          <div className="shrink-0 p-5 border-t border-[#E4D8C3] bg-[#FFFDF8] flex flex-col gap-2.5 z-20">
            {order &&
              unpaidDrawerOrders.length > 0 &&
              isDineInOrder &&
              (!isServed || isChairStillKitchenActive) && (
                <p
                  data-testid="drawer-awaiting-served-hint"
                  className="rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] font-semibold text-[#9A5B13]"
                >
                  Payment enables after all items are served ({firstUnservedStatus}).
                </p>
              )}
            {canVacateChair && (
              <div
                data-testid="drawer-vacate-chair-panel"
                className="flex flex-col gap-2 rounded-xl border border-[#3F6B3A]/25 bg-[#EEF3E8]/65 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#284724]">
                    {canVacateCancelledChair
                      ? `Order Cancelled • Chair ${targetChairCode}`
                      : `Paid & Served • Chair ${targetChairCode}`}
                  </span>
                </div>
                {vacateError && (
                  <p role="alert" className="text-[11px] font-semibold text-[#B91C1C]">
                    {vacateError}
                  </p>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  data-testid="drawer-vacate-chair-btn"
                  disabled={!isOnline || vacateMutation.isPending}
                  isLoading={vacateMutation.isPending}
                  onClick={() => vacateMutation.mutate()}
                  className="!bg-[#3F6B3A] hover:!bg-[#284724]"
                >
                  Vacate Chair
                </Button>
              </div>
            )}
            {hasOtherChairBalanceDue && (
              <p
                data-testid="drawer-chair-other-balance-hint"
                className="rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] font-semibold text-[#9A5B13]"
              >
                {effectiveChairBalanceDue && effectiveChairBalanceDue > 0
                  ? `Chair ${targetChairCode} still has ${formatInr(effectiveChairBalanceDue)} unpaid on another order.`
                  : `Chair ${targetChairCode} still has unserved or unpaid items on another order.`}
              </p>
            )}
            {canCollectPayment && order && (
              <Button
                type="button"
                variant="primary"
                size="md"
                data-testid="drawer-open-payment-btn"
                disabled={!isOnline || balanceDue <= 0}
                leftIcon={<Wallet size={16} aria-hidden="true" />}
                onClick={() => {
                  setSettleError(null);
                  setPaymentMode("UPI");
                  setCashTendered("");
                  setPaymentRef("");
                  setDrawerView("payment");
                  syncPaymentSelection(
                    paymentTargetOrders.map((ord) => ord.id),
                    "UPI",
                  );
                }}
                className="w-full !bg-[#3F6B3A] hover:!bg-[#284724]"
              >
                Payment ({formatInr(balanceDue)})
              </Button>
            )}
            {isManager &&
              order &&
              order.paymentStatus === "PARTIAL" &&
              targetChairCode &&
              balanceDue > 0 && (
                <div
                  data-testid="drawer-split-writeoff-panel"
                  className="flex flex-col gap-2 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#92400E]">
                      Split Bill Partially Paid · {formatInr(balanceDue)} left
                    </span>
                    <button
                      type="button"
                      data-testid="drawer-toggle-writeoff-btn"
                      onClick={() => {
                        setWriteOffError(null);
                        setShowWriteOffBox((prev) => !prev);
                      }}
                      className="cursor-pointer text-[11px] font-bold text-[#9A3412] underline"
                    >
                      {showWriteOffBox ? "Cancel" : "Write Off Walk-Out Balance"}
                    </button>
                  </div>
                  {showWriteOffBox && (
                    <div className="flex flex-col gap-2">
                      <input
                        type="text"
                        data-testid="drawer-writeoff-reason-input"
                        value={writeOffReason}
                        onChange={(e) => {
                          setWriteOffError(null);
                          setWriteOffReason(e.target.value);
                        }}
                        placeholder="Reason (e.g. Friend left early / walk-out)"
                        className="h-9 w-full rounded-lg border border-[#E4D8C3] bg-white px-2.5 text-xs text-[#3B2A1E] outline-none focus:border-[#8B5E3C]"
                      />
                      {writeOffError && (
                        <p role="alert" className="text-[11px] font-semibold text-[#B91C1C]">
                          {writeOffError}
                        </p>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="drawer-confirm-writeoff-btn"
                        disabled={!isOnline || writeOffMutation.isPending}
                        isLoading={writeOffMutation.isPending}
                        onClick={() => writeOffMutation.mutate()}
                        className="!border-[#B45309] !bg-white !text-[#92400E] hover:!bg-[#FFFBEB]"
                      >
                        Confirm Write-Off ({formatInr(balanceDue)})
                      </Button>
                    </div>
                  )}
                </div>
              )}
            {canShowCancelOrder && !isOnline && (
              <p
                data-testid="drawer-cancel-offline-hint"
                className="text-[11px] font-medium text-[#7A6A5A]"
              >
                Reconnect to the network to cancel this order.
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              {(() => {
                const splitRemainingPaise =
                  typeof chairSplitQuery.data?.remainingDuePaise === "number"
                    ? chairSplitQuery.data.remainingDuePaise
                    : null;
                const canPrintCompleteBill =
                  Boolean(order) &&
                  order?.status !== "CANCELLED" &&
                  summaryOrders.length > 0 &&
                  summaryOrders.every(
                    (ord) =>
                      ord.paymentStatus === "PAID" &&
                      (typeof ord.balanceDue === "number" ? ord.balanceDue <= 0 : true),
                  ) &&
                  (splitRemainingPaise === null || splitRemainingPaise <= 0);
                return (
                  <button
                    type="button"
                    id="drawerPrintBtn"
                    aria-label="Print Receipt"
                    disabled={!canPrintCompleteBill}
                    title={
                      canPrintCompleteBill
                        ? "Print Official Bill Receipt"
                        : "Complete full chair payment to enable official bill printing"
                    }
                    onClick={handlePrintDrawerReceipt}
                    className={`p-2 transition-colors flex items-center justify-center ${
                      canPrintCompleteBill
                        ? "text-[#5C3D26] hover:text-[#3B2A1E] cursor-pointer"
                        : "text-[#B8A99A] opacity-50 cursor-not-allowed"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">print</span>
                  </button>
                );
              })()}
              {canShowCancelOrder && (
                <Button
                  type="button"
                  id="drawerCancelOrderBtn"
                  variant="outline"
                  size="sm"
                  disabled={!isOnline}
                  leftIcon={<XCircle size={15} aria-hidden="true" />}
                  className="!rounded-xl !bg-[#FFFDF8] !border-[#A12622] !text-[#A12622] hover:!bg-[#FDF1E1]/60 !px-4 !text-xs !font-bold cursor-pointer"
                  title={
                    isOnline
                      ? "Cancel this order"
                      : "Cancel Order is unavailable while offline"
                  }
                  onClick={handleCancelClick}
                >
                  Cancel Order
                </Button>
              )}
            </div>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}

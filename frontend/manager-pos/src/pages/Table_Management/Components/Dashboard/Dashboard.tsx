import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import axios from "axios";
import type {} from "../../../../AppRouter";
import { usePosLayout, usePosPageHeader } from "../../../../components/Layout/PosLayoutContext";
import { useAuthStore } from "../../../../lib/authStore";
import { DashboardKpiGrid } from "../../../../components/Dashboard/DashboardKpiGrid";
import { DashboardBreakdown } from "../../../../components/Dashboard/DashboardBreakdown";
import { DashboardOrdersTable } from "../../../../components/Dashboard/DashboardOrdersTable";
import { DashboardOrderDrawer } from "../../../../components/Dashboard/DashboardOrderDrawer";
import { DashboardDateRangeFilter } from "../../../../components/Dashboard/DashboardDateRangeFilter";
import { downloadDashboardOrdersCsv } from "../../../../components/Dashboard/DashboardOrdersExport";
import { ChairsModal } from "../../../../components/Dashboard/ChairsModal";
import {
  OrderCancelModal,
  type OrderCancelPayload,
} from "../../../../components/Dashboard/OrderCancelModal";
import { useNotification } from "../../../../components/Notification/useNotification";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import { useCentrifugoStore } from "../../../../lib/centrifugo/centrifugoStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import {
  formatInr,
  formatIstDate,
  formatIstTime,
  getTodayIstDate,
  istDateRangeToUtcInstants,
  type OrderView,
} from "../../Types/Orders";
import { cancelOrder } from "../Billing/orderApi";
import { getOrders } from "./ordersApi";
import {
  applyOrderSettlementToCache,
  getOrderDetailQueryKey,
  useOrdersList,
} from "./useOrders";
import { useCatalogSync } from "../../Hooks/useCatalogSync";
import { useCentrifugo } from "../../Hooks/useCentrifugo";
import { useNetworkStatus } from "../../Hooks/useNetworkStatus";
import {
  getAnalyticsErrorMessage,
  useAnalyticsSummary,
} from "./useAnalyticsSummary";
import { computeSummaryFromOrders } from "./analyticsSummary";
import "../../../../Styles/Dashboard.css";

export default function Dashboard() {
  const { setSidebarCollapsed } = usePosLayout();
  const [searchText, setSearchText] = useState("");
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.classList.toggle("light", !isDark);
  }, [isDark]);

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedSessionOrders, setSelectedSessionOrders] = useState<OrderView[] | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tablesModalOpen, setTablesModalOpen] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState<OrderView | null>(null);
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const userRole = useAuthStore((state) => state.user?.role);
  const normalizedRole = userRole?.trim().toUpperCase();
  const isManager =
    normalizedRole === "MANAGER" || normalizedRole === "ROLE_MANAGER";
  const notification = useNotification();
  const isOnline = useNetworkStatus();
  const isOfflineSkeleton = !isOnline || showSkeleton;

  useCentrifugo({
    onOrderPaid: (event) => {
      applyOrderSettlementToCache(queryClient, tenantId, event);
    },
    onOrderStatusChanged: (event) => {
      void queryClient.invalidateQueries({
        queryKey: getOrderDetailQueryKey(tenantId, event.orderId),
      });
    },
  });

  const searchInputRef = useRef<HTMLInputElement>(null);

  const navigate = useNavigate({ from: "/pos/dashboard" });
  const search = useSearch({ from: "/pos/dashboard" });
  const todayIst = useMemo(() => getTodayIstDate(), []);
  const from = search.from ?? todayIst;
  const to = search.to ?? todayIst;
  const summaryQuery = useAnalyticsSummary(from, to);
  const utcRange = useMemo(
    () => istDateRangeToUtcInstants(from, to),
    [from, to],
  );
  const ordersQuery = useOrdersList({
    page: 0,
    size: 100,
    from: utcRange.from,
    to: utcRange.to,
  });

  // Effective summary: use the backend daily-sales summary when it contains
  // real data; otherwise derive KPIs from the orders already loaded so the
  // cards never show ₹0.00 while the orders table below has real data.
  const orders = ordersQuery.data?.content ?? [];
  const computedSummary = computeSummaryFromOrders(orders);
  const effectiveSummary = useMemo(() => {
    const backendSummary = summaryQuery.data;
    const hasBackendGross =
      backendSummary && (backendSummary.grossSalesRevenue ?? 0) > 0;
    const hasBackendTax =
      backendSummary && (backendSummary.totalTaxCollected ?? 0) > 0;
    const hasComputedTax = (computedSummary.totalTaxCollected ?? 0) > 0;

    // If the backend reports gross revenue but zero tax while the visible
    // orders have real tax, there is a business-date vs createdAt mismatch
    // (caused by the hotel day cutoff). Fall back to orders-derived values so
    // every card matches the orders table below.
    if (hasBackendGross && !hasBackendTax && hasComputedTax) {
      return computedSummary;
    }

    if (hasBackendGross) return backendSummary;
    return computedSummary;
  }, [summaryQuery.data, computedSummary]);
  const catalogQuery = useCatalogSync();
  const [exporting, setExporting] = useState(false);

  // Connect search, keyboard, skeleton, and theme to PosLayout's PosHeader
  const pageHeader = useMemo(() => ({
    searchText,
    onSearchChange: setSearchText,
    searchPlaceholder: "Search by Order ID, chair, or items...",
    searchAriaLabel: "Search orders by Order ID, chair, or items",
    searchInputRef,
    isKeyboardOpen: keyboardOpen,
    onToggleKeyboard: () => setKeyboardOpen((open) => !open),
    onClearSearch: () => setSearchText(""),
    isSkeletonPreview: showSkeleton,
    onToggleSkeleton: () => setShowSkeleton((prev) => !prev),
    isDark,
    onToggleTheme: () => setIsDark((prev) => !prev),
  }), [searchText, keyboardOpen, showSkeleton, isDark]);

  usePosPageHeader(pageHeader);

  // Keyboard shortcut Ctrl+B / Cmd+B for sidebar toggle
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
      if (e.key === "Escape") {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setSidebarCollapsed]);

  const handleSelectOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    setDrawerOpen(true);
  };

  const cancelMutation = useMutation({
    mutationFn: async ({
      order,
      payload,
    }: {
      order: OrderView;
      payload: OrderCancelPayload;
    }) => {
      const combinedReason = payload.notes
        ? `${payload.reason} - ${payload.notes}`.slice(0, 500)
        : payload.reason;
      const refundConfirmed =
        payload.refundConfirmed ??
        (order.paymentStatus === "PAID" || order.paymentStatus === "PARTIAL");
      return cancelOrder(order.id, combinedReason, refundConfirmed);
    },
    onSuccess: (cancelledOrder) => {
      const tenantKey = tenantId ?? "anonymous";
      setCancellingOrder(null);
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey],
      });
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantKey],
      });
      void queryClient.invalidateQueries({
        queryKey: getOrderDetailQueryKey(tenantId, cancelledOrder.id),
      });
      if (cancelledOrder.refundStatus === "REFUNDED") {
        const refundAmount =
          cancelledOrder.refundedAmount > 0
            ? cancelledOrder.refundedAmount
            : cancelledOrder.grandTotal;
        notification.success(
          `Order ${cancelledOrder.orderNumber} cancelled and refunded (${formatInr(refundAmount)}).`,
        );
      } else {
        notification.success(
          `Order ${cancelledOrder.orderNumber} cancelled (no refund).`,
        );
      }
    },
    onError: (err) => {
      let message = "Unable to cancel order. Please try again.";
      if (axios.isAxiosError(err)) {
        const apiMessage = (err.response?.data as { message?: unknown } | undefined)
          ?.message;
        if (typeof apiMessage === "string" && apiMessage.trim().length > 0) {
          message = apiMessage;
        } else if (err.response?.status === 403) {
          message = "Only a manager can cancel orders.";
        } else if (err.response?.status === 409) {
          message = "Order is already cancelled or cannot be modified.";
        }
      } else if (err instanceof Error && err.message) {
        message = err.message;
      }
      notification.error(message);
    },
  });

  useEffect(() => {
    let prevLastOrder = useCentrifugoStore.getState().lastOrder;

    const unsubscribe = useCentrifugoStore.subscribe((state) => {
      const nextOrder = state.lastOrder;
      if (!nextOrder || nextOrder === prevLastOrder) {
        return;
      }
      prevLastOrder = nextOrder;

      if (nextOrder.status?.toUpperCase() === "CANCELLED" && nextOrder.orderId) {
        const tenantKey = tenantId ?? "anonymous";
        void queryClient.invalidateQueries({
          queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey],
        });
        void queryClient.invalidateQueries({
          queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantKey],
        });
        void queryClient.invalidateQueries({
          queryKey: getOrderDetailQueryKey(tenantId, nextOrder.orderId),
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [queryClient, tenantId]);

  const handleExportReport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const utcRange = istDateRangeToUtcInstants(from, to);
      const page = await getOrders({
        page: 0,
        size: 100,
        sort: "createdAt,desc",
        from: utcRange.from,
        to: utcRange.to,
      });
      const rows = page.content.map((order) => ({
        id: order.id,
        date: formatIstDate(order.createdAt),
        time: formatIstTime(order.createdAt),
        orderId: order.orderNumber,
        items:
          order.items.length === 0
            ? "No items"
            : order.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
        beforeTax: formatInr(order.subtotal),
        afterTax: formatInr(order.grandTotal),
        paymentMode: order.paymentStatus,
        status: order.status,
      }));
      downloadDashboardOrdersCsv(rows);
    } finally {
      setExporting(false);
    }
  };

  const handleApplyDateRange = (newFrom: string, newTo: string) => {
    navigate({
      to: "/pos/dashboard",
      search: (prev) => ({
        ...prev,
        from: newFrom,
        to: newTo,
      }),
    });
  };

  return (
    <>
      <div className="flex flex-col w-full text-[#3B2A1E] px-6 py-5">
        {/* Header Controls & Telemetry Action Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-4">
          <div className="flex flex-col">
            <h1
              className="text-3xl font-bold text-[#3B2A1E] tracking-tight mt-0.5"
              style={{ fontFamily: "Newsreader, Georgia, serif" }}
            >
              Dashboard
            </h1>
          </div>

          {/* Right Controls: Date Filter, Chairs & QR, Export */}
          <div className="flex items-center flex-wrap gap-space-sm relative">
            <DashboardDateRangeFilter
              from={from}
              to={to}
              onApply={handleApplyDateRange}
            />

            {isManager && (
              <button
                type="button"
                data-testid="open-tables-modal-btn"
                onClick={() => setTablesModalOpen(true)}
                className="h-10 px-space-md bg-[#FAF3E6] hover:bg-[#F4EBDA] text-[#5C3D26] border border-[#E4D8C3] font-label-lg text-xs font-bold rounded-lg transition-all flex items-center gap-space-xs shadow-sm cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">
                  qr_code_2
                </span>
                <span>Chairs &amp; QR</span>
              </button>
            )}

            {/* Export Report Button */}
            <button
              type="button"
              disabled={exporting}
              aria-label={exporting ? "Exporting Report" : "Export Report"}
              title={exporting ? "Exporting..." : "Export Report"}
              onClick={() => void handleExportReport()}
              className="h-10 w-10 bg-[#8B5E3C] hover:bg-[#7A5132] text-[#FFFFFF] rounded-lg transition-all flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
            </button>
          </div>
        </div>

        {/* KPI Bento Matrix (4 Cards) */}
        <DashboardKpiGrid
          summary={effectiveSummary}
          isLoading={summaryQuery.isPending || isOfflineSkeleton}
          error={
            summaryQuery.error
              ? getAnalyticsErrorMessage(summaryQuery.error)
              : undefined
          }
          onRetry={() => void summaryQuery.refetch()}
        />

        {/* Secondary Analytics Row: 50% / 50% Split */}
        <DashboardBreakdown
          summary={effectiveSummary}
          isLoading={summaryQuery.isPending || isOfflineSkeleton}
          error={
            summaryQuery.error
              ? getAnalyticsErrorMessage(summaryQuery.error)
              : undefined
          }
          onRetry={() => void summaryQuery.refetch()}
          orders={ordersQuery.data?.content}
          catalog={catalogQuery.data}
          ordersLoading={ordersQuery.isPending || isOfflineSkeleton}
          ordersError={
            ordersQuery.error
              ? getAnalyticsErrorMessage(ordersQuery.error)
              : undefined
          }
          onRetryOrders={() => void ordersQuery.refetch()}
        />

        {/* Order Details Table Section */}
        <DashboardOrdersTable
          from={from}
          to={to}
          searchQuery={searchText}
          isOfflineSkeleton={isOfflineSkeleton}
          onSelectOrder={(orderId) => {
            setSelectedSessionOrders(null);
            handleSelectOrder(orderId);
          }}
          onSelectSession={(orders) => {
            if (orders.length === 0) return;
            setSelectedSessionOrders(orders);
            handleSelectOrder(orders[0].id);
          }}
        />
      </div>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Dashboard touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchText((prev) => prev + key)}
            onBackspace={() => setSearchText((prev) => prev.slice(0, -1))}
            onClear={() => setSearchText("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      {/* ================= ORDER DETAIL DRAWER ================= */}
      <DashboardOrderDrawer
        orderId={selectedOrderId}
        sessionOrders={selectedSessionOrders}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedSessionOrders(null);
        }}
        onCancelClick={(order) => setCancellingOrder(order)}
      />

      {/* ================= CHAIRS & QR MODAL ================= */}
      <ChairsModal
        isOpen={tablesModalOpen}
        onClose={() => setTablesModalOpen(false)}
      />

      {/* ================= ORDER CANCELLATION MODAL ================= */}
      <OrderCancelModal
        isOpen={Boolean(cancellingOrder)}
        onClose={() => {
          if (!cancelMutation.isPending) {
            setCancellingOrder(null);
          }
        }}
        orderNumber={cancellingOrder?.orderNumber ?? null}
        paymentStatus={cancellingOrder?.paymentStatus}
        orderAmount={cancellingOrder?.grandTotal ?? null}
        isSubmitting={cancelMutation.isPending}
        onConfirm={(payload) => {
          if (!cancellingOrder) return;
          cancelMutation.mutate({ order: cancellingOrder, payload });
        }}
      />
    </>
  );
}

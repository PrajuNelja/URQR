import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PaymentMethodSchema, type PaymentMethod } from "@urqr/types";
import axios from "axios";
import { useAuthStore } from "../../lib/authStore";
import { LIVE_CHAIRS_KEY } from "../../lib/chairsApi";
import { WAITER_LIVE_TABLES_KEY } from "../../pages/Waiter/waiterApi";
import { syncWaiterPaymentSelection } from "../../pages/Waiter/Services/WaiterTabletApi";
import type { PaymentSettlementMode } from "../../pages/Waiter/Types/waiterTablet.types";
import { WaiterTabletPaymentPanel } from "../../pages/Waiter/Components/WaiterTabletPaymentPanel";
import { DASHBOARD_QUERY_KEY } from "../../queryClient";
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";
import { recordPayment } from "../../pages/Table_Management/Components/Billing/orderApi";
import { getOrderDetailQueryKey } from "../../pages/Table_Management/Components/Dashboard/useOrders";
import { PopupModal } from "../PopupModal/PopupModal";
import {
  formatInr,
  formatIstDate,
  formatIstTime,
  istDateRangeToUtcInstants,
  resolveOrderRefundSummary,
  type BackendOrderStatus,
  type BackendPaymentStatus,
  type OrderView,
} from "../../pages/Table_Management/Types/Orders";
import {
  getOrdersErrorMessage,
  useOrdersList,
} from "../../pages/Table_Management/Components/Dashboard/useOrders";
import { downloadDashboardOrdersCsv } from "./DashboardOrdersExport";
import { DashboardOrdersTableRowsSkeleton } from "./DashboardSkeleton";
import { SearchInput } from "../InputField/SearchInput";

interface DashboardOrdersTableProps {
  from?: string;
  to?: string;
  searchQuery?: string;
  isOfflineSkeleton?: boolean;
  onSelectOrder?: (orderId: string) => void;
  onSelectSession?: (orders: OrderView[]) => void;
}

type StatusFilterMode = "ALL" | BackendOrderStatus;

interface FilterOption {
  mode: StatusFilterMode;
  label: string;
  icon: string;
}

const filterOptions: FilterOption[] = [
  { mode: "ALL", label: "All Statuses", icon: "select_all" },
  { mode: "COMPLETED", label: "Completed", icon: "check_circle" },
  { mode: "OPEN", label: "Open", icon: "pending" },
  { mode: "CANCELLED", label: "Cancelled", icon: "cancel" },
];

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

type PaginationItem = number | "ellipsis";

function buildPaginationItems(currentPage: number, totalPages: number): PaginationItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const last = totalPages - 1;
  if (currentPage <= 3) {
    return [0, 1, 2, 3, 4, "ellipsis", last];
  }
  if (currentPage >= last - 3) {
    return [0, "ellipsis", last - 4, last - 3, last - 2, last - 1, last];
  }
  return [0, "ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", last];
}

function getOrderStatusBadge(
  status: BackendOrderStatus,
  kitchenStatus?: string | null,
) {
  if (status === "CANCELLED") {
    return {
      label: "Cancelled",
      container: "bg-[#F3EFE8] border-[#D9CDB8] text-[#5E5042]",
      dot: "bg-[#5E5042]",
    };
  }
  const normalizedKitchen = kitchenStatus?.trim().toUpperCase();
  if (normalizedKitchen === "QUEUED" || normalizedKitchen === "PREPARING") {
    return {
      label: "In Kitchen",
      container: "bg-[#FEF6E7] border-[#F3D9A4] text-[#B56E18]",
      dot: "bg-[#D9821E]",
    };
  }
  if (normalizedKitchen === "READY") {
    return {
      label: "Ready",
      container: "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]",
      dot: "bg-[#2A7B46]",
    };
  }
  if (status === "COMPLETED") {
    return {
      label: "Completed",
      container: "bg-[#EEF3E8] border-[#3F6B3A]/20 text-[#3F6B3A]",
      dot: "bg-[#3F6B3A]",
    };
  }
  return {
    label: "Open",
    container: "bg-[#FAF3E6] border-[#8B5E3C]/25 text-[#8B5E3C]",
    dot: "bg-[#8B5E3C]",
  };
}

function getPaymentStatusBadge(paymentStatus: BackendPaymentStatus) {
  switch (paymentStatus) {
    case "PAID":
      return {
        label: "Paid",
        dot: "#3F6B3A",
        container: "bg-[#EEF3E8] border-[#3F6B3A]/25 text-[#3F6B3A]",
      };
    case "PARTIAL":
      return {
        label: "Partial",
        dot: "#8B5E3C",
        container: "bg-[#FEF3C7] border-[#F59E0B]/40 text-[#92400E]",
      };
    case "UNPAID":
      return {
        label: "Unpaid",
        dot: "#B91C1C",
        container: "bg-[#FEE2E2] border-[#FCA5A5] text-[#B91C1C]",
      };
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

function resolveOrderPaymentMethod(raw?: string | null): PaymentMethod | null {
  if (typeof raw !== "string") return null;
  const parsed = PaymentMethodSchema.safeParse(raw.trim().toUpperCase());
  return parsed.success ? parsed.data : null;
}

function summarizeItems(order: OrderView): string {
  if (order.items.length === 0) return "No items";
  const summary = order.items
    .slice(0, 2)
    .map((item) => `${item.quantity}x ${item.name}`)
    .join(", ");
  return order.items.length > 2
    ? `${summary} +${order.items.length - 2} more`
    : summary;
}

interface OrderSessionGroup {
  key: string;
  chairCode: string | null;
  customerName: string | null;
  orders: OrderView[];
  primaryOrder: OrderView;
  totalSubtotal: number;
  totalGrandTotal: number;
}

function summarizeOrdersItems(orders: OrderView[]): string {
  const allItems = orders.flatMap((o) => o.items);
  if (allItems.length === 0) return "No items";
  const summary = allItems
    .slice(0, 2)
    .map((item) => `${item.quantity}x ${item.name}`)
    .join(", ");
  return allItems.length > 2 ? `${summary} +${allItems.length - 2} more` : summary;
}

function groupOrdersByChairSession(orders: OrderView[]): OrderSessionGroup[] {
  const groups: OrderSessionGroup[] = [];
  const SETTLEMENT_WINDOW_MS = 120_000;

  for (const order of orders) {
    const chairKey = (order.chairCode || order.tableCode || "").trim().toUpperCase();
    const orderUpdatedMs = Date.parse(order.updatedAt);

    const matchingGroup =
      chairKey && order.status !== "CANCELLED"
        ? groups.find((g) => {
            if (g.chairCode !== chairKey) return false;
            const rep = g.primaryOrder;
            if (rep.status === "CANCELLED") return false;
            if (rep.paymentStatus === "PAID" && order.paymentStatus === "PAID") {
              const repMs = Date.parse(rep.updatedAt);
              return (
                (rep.paymentMethod ?? null) === (order.paymentMethod ?? null) &&
                Number.isFinite(repMs) &&
                Number.isFinite(orderUpdatedMs) &&
                Math.abs(repMs - orderUpdatedMs) <= SETTLEMENT_WINDOW_MS
              );
            }
            return (
              rep.status === "OPEN" &&
              order.status === "OPEN" &&
              rep.paymentStatus !== "PAID" &&
              order.paymentStatus !== "PAID"
            );
          })
        : undefined;

    if (matchingGroup) {
      matchingGroup.orders.push(order);
      if (!matchingGroup.customerName && order.customerName?.trim()) {
        matchingGroup.customerName = order.customerName.trim();
      }
      matchingGroup.totalSubtotal = Number(
        (matchingGroup.totalSubtotal + order.subtotal).toFixed(2),
      );
      matchingGroup.totalGrandTotal = Number(
        (matchingGroup.totalGrandTotal + order.grandTotal).toFixed(2),
      );
    } else {
      groups.push({
        key: order.id,
        chairCode: chairKey || null,
        customerName: order.customerName?.trim() || null,
        orders: [order],
        primaryOrder: order,
        totalSubtotal: order.subtotal,
        totalGrandTotal: order.grandTotal,
      });
    }
  }
  return groups;
}

export function DashboardOrdersTable({
  from,
  to,
  searchQuery,
  isOfflineSkeleton = false,
  onSelectOrder,
  onSelectSession,
}: DashboardOrdersTableProps) {
  const isOnline = useNetworkStatus();
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const showTableSkeleton = isOfflineSkeleton || !isOnline;
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>("ALL");
  const [groupSessions, setGroupSessions] = useState(true);
  const [collectOrder, setCollectOrder] = useState<OrderView | null>(null);
  const [collectMethod, setCollectMethod] = useState<PaymentSettlementMode>("UPI");
  const [collectCashTendered, setCollectCashTendered] = useState("");
  const [collectReference, setCollectReference] = useState("");
  const [collectLiveUpiUri, setCollectLiveUpiUri] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [collectSuccessMsg, setCollectSuccessMsg] = useState<string | null>(null);

  const syncCollectSelection = (
    targetOrderId: string | undefined,
    mode: PaymentSettlementMode | "NONE",
  ) => {
    if (!targetOrderId) return;
    void syncWaiterPaymentSelection([targetOrderId], mode).then((result) => {
      if (mode === "UPI" && result?.upiUri) {
        setCollectLiveUpiUri(result.upiUri);
      } else if (mode !== "UPI") {
        setCollectLiveUpiUri(null);
      }
    });
  };

  const closeCollectModal = (orderToClear?: OrderView | null) => {
    if (orderToClear?.id) {
      syncCollectSelection(orderToClear.id, "NONE");
    }
    setCollectOrder(null);
    setCollectMethod("UPI");
    setCollectCashTendered("");
    setCollectReference("");
    setCollectLiveUpiUri(null);
    setCollectError(null);
  };

  const collectPaymentMutation = useMutation({
    mutationFn: async (order: OrderView) => {
      const amountToCollect = Math.max(
        0,
        Number(
          (
            order.balanceDue ??
            order.grandTotal - (order.paidAmount ?? 0)
          ).toFixed(2),
        ),
      );
      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `settle-${order.id}-${Date.now()}`;
      return recordPayment(
        order.id,
        collectMethod,
        idempotencyKey,
        amountToCollect,
        collectReference.trim() || undefined,
      );
    },
    onSuccess: (_res, order) => {
      const tenantKey = tenantId ?? "anonymous";
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey],
      });
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantKey],
      });
      void queryClient.invalidateQueries({
        queryKey: getOrderDetailQueryKey(tenantId, order.id),
      });
      void queryClient.invalidateQueries({
        queryKey: LIVE_CHAIRS_KEY,
      });
      void queryClient.invalidateQueries({
        queryKey: WAITER_LIVE_TABLES_KEY,
      });
      const amountToCollect = Math.max(
        0,
        Number(
          (
            order.balanceDue ??
            order.grandTotal - (order.paidAmount ?? 0)
          ).toFixed(2),
        ),
      );
      setCollectSuccessMsg(
        `Collected ${formatInr(amountToCollect)} via ${collectMethod} for ${order.orderNumber}.`,
      );
      setCollectOrder(null);
      setCollectMethod("UPI");
      setCollectCashTendered("");
      setCollectReference("");
      setCollectLiveUpiUri(null);
      setCollectError(null);
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)?.message;
        setCollectError(
          typeof msg === "string" && msg.trim()
            ? msg
            : "Payment settlement failed. Verify order state and try again.",
        );
        return;
      }
      setCollectError(err instanceof Error ? err.message : "Payment settlement failed.");
    },
  });
  const rangeKey = `${from ?? ""}:${to ?? ""}`;
  const [pageState, setPageState] = useState({ rangeKey, page: 0 });
  const page = pageState.rangeKey === rangeKey ? pageState.page : 0;
  const setPage = (updater: number | ((prev: number) => number)) => {
    setPageState((prev) => {
      const current = prev.rangeKey === rangeKey ? prev.page : 0;
      const next = typeof updater === "function" ? updater(current) : updater;
      return { rangeKey, page: next };
    });
  };
  const [pageSize, setPageSize] = useState<number>(10);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownBtnRef = useRef<HTMLButtonElement>(null);

  const utcRange = useMemo(
    () => istDateRangeToUtcInstants(from, to),
    [from, to],
  );

  const ordersQuery = useOrdersList({
    page,
    size: pageSize,
    status: statusFilter === "ALL" ? undefined : statusFilter,
    from: utcRange.from,
    to: utcRange.to,
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownOpen &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        dropdownBtnRef.current &&
        !dropdownBtnRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, [dropdownOpen]);

  const rawOrders = useMemo(
    () => ordersQuery.data?.content ?? [],
    [ordersQuery.data?.content],
  );
  const totalElements = ordersQuery.data?.totalElements ?? 0;
  const totalPages = Math.max(1, ordersQuery.data?.totalPages ?? 1);
  const currentPage = ordersQuery.data?.number ?? page;

  const effectiveSearch = searchQuery ?? search;
  const visibleOrders = useMemo(() => {
    const query = effectiveSearch.trim().toLowerCase();
    if (!query) return rawOrders;
    return rawOrders.filter((order) => {
      const itemsText = order.items.map((item) => item.name).join(" ");
      const haystack =
        `${order.orderNumber} ${order.id} ${order.customerName ?? ""} ${order.chairCode ?? ""} ${order.tableCode ?? ""} ${order.tableLabel ?? ""} ${order.orderSource ?? ""} ${itemsText} ${order.status} ${order.paymentStatus} ${order.paymentMethod ?? ""}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [rawOrders, effectiveSearch]);

  const handleExportCsv = () => {
    const csvRows = visibleOrders.map((order) => {
      const paymentMethod = resolveOrderPaymentMethod(order.paymentMethod);
      const statusLabel = getPaymentStatusBadge(order.paymentStatus).label;
      return {
        id: order.id,
        date: formatIstDate(order.createdAt),
        time: formatIstTime(order.createdAt),
        orderId: order.orderNumber,
        items: summarizeItems(order),
        beforeTax: formatInr(order.subtotal),
        afterTax: formatInr(order.grandTotal),
        paymentMode: paymentMethod ? `${statusLabel} (${paymentMethod})` : statusLabel,
        status: getOrderStatusBadge(order.status, order.kitchenStatus).label,
      };
    });
    downloadDashboardOrdersCsv(csvRows);
  };

  const sessionGroups = useMemo(
    () =>
      groupSessions
        ? groupOrdersByChairSession(visibleOrders)
        : visibleOrders.map((order) => ({
            key: order.id,
            chairCode: (order.chairCode || order.tableCode || "").trim().toUpperCase() || null,
            customerName: order.customerName?.trim() || null,
            orders: [order],
            primaryOrder: order,
            totalSubtotal: order.subtotal,
            totalGrandTotal: order.grandTotal,
          })),
    [visibleOrders, groupSessions],
  );

  const rangeStart = totalElements > 0 ? currentPage * pageSize + 1 : 0;
  const rangeEnd = Math.min((currentPage + 1) * pageSize, totalElements);

  return (
    <div className="bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl shadow-sm overflow-hidden mb-gutter-lg">
      {/* Top Section Header */}
      <div className="p-space-lg border-b border-[#E4D8C3] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h3
            className="text-xl font-bold text-[#3B2A1E]"
            style={{ fontFamily: "Newsreader, Georgia, serif" }}
          >
            Order Details
          </h3>
          <span
            id="ordersCountBadge"
            className="px-2.5 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E4D8C3] font-ticket-mono text-xs font-bold text-[#8B5E3C]"
            style={{ fontFamily: "'JetBrains Mono', monospace" }}
          >
            {totalElements === 1 ? "1 Order" : `${totalElements} Orders`}
          </span>
          <button
            type="button"
            data-testid="toggle-group-sessions-btn"
            aria-pressed={groupSessions}
            onClick={() => setGroupSessions((prev) => !prev)}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
              groupSessions
                ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                : "bg-[#FAF3E6] border-[#E4D8C3] text-[#5C3D26] hover:border-[#8B5E3C]"
            }`}
          >
            {groupSessions ? "Grouped by Chair" : "Individual Rounds"}
          </button>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {/* Status Filter Dropdown (standalone when header search is wired, or inside SearchInput) */}
          <div
            className={`relative flex items-center ${searchQuery === undefined ? "w-64" : ""}`}
            id="orderSearchFilterWrapper"
          >
            {searchQuery === undefined ? (
              <SearchInput
                id="orderSearchInput"
                aria-label="Search orders by Order ID or items"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch("")}
                placeholder="Search by Order ID, Items..."
                fieldSize="sm"
                wrapperClassName="w-64"
                className="!h-9 !pl-10 !rounded-lg !bg-[#FAF3E6] !border-[#E4D8C3] font-body-md !text-xs !text-[#3B2A1E] placeholder:!text-[#7A6A5A] focus:!bg-[#FFFDF8] focus:!border-[#8B5E3C]"
                endAdornment={
                  <button
                    ref={dropdownBtnRef}
                    id="orderFilterDropdownBtn"
                    type="button"
                    aria-label="Filter order statuses"
                    aria-expanded={dropdownOpen}
                    onClick={() => setDropdownOpen((open) => !open)}
                    className="text-[#7A6A5A] hover:text-[#3B2A1E] flex items-center justify-center p-0.5 rounded cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      filter_list
                    </span>
                  </button>
                }
              />
            ) : (
              <button
                ref={dropdownBtnRef}
                id="orderFilterDropdownBtn"
                type="button"
                aria-label="Filter order statuses"
                aria-expanded={dropdownOpen}
                onClick={() => setDropdownOpen((open) => !open)}
                className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter === "ALL"
                    ? "bg-[#FAF3E6] border-[#E4D8C3] text-[#3B2A1E] hover:border-[#8B5E3C]"
                    : "bg-[#5C3D26] border-[#5C3D26] text-white"
                }`}
              >
                <span className="material-symbols-outlined text-[17px]">
                  filter_list
                </span>
                <span>
                  {filterOptions.find((o) => o.mode === statusFilter)?.label ??
                    "All Statuses"}
                </span>
              </button>
            )}

            {dropdownOpen && (
              <div
                ref={dropdownRef}
                id="orderFilterDropdown"
                className="absolute top-full right-0 mt-2 z-50 p-1.5 flex flex-col gap-1 bg-[#FFFDF8] border border-[#E4D8C3] rounded-xl shadow-[0_10px_25px_-5px_rgba(59,42,30,0.18)] min-w-[200px]"
              >
                {filterOptions.map((opt) => {
                  const isSelected = statusFilter === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      data-mode={opt.mode}
                      onClick={() => {
                        setStatusFilter(opt.mode);
                        setPage(0);
                        setDropdownOpen(false);
                      }}
                      className={`order-filter-item w-full flex items-center justify-between px-3.5 py-2 rounded-lg text-xs transition-all cursor-pointer text-left ${
                        isSelected
                          ? "bg-[#3B2A1E] text-[#FFFFFF] font-semibold shadow-sm"
                          : "text-[#3B2A1E] hover:bg-[#FAF3E6] font-medium"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`material-symbols-outlined text-[17px] ${
                            isSelected ? "text-white" : "text-[#7A6A5A]"
                          }`}
                        >
                          {opt.icon}
                        </span>
                        <span>{opt.label}</span>
                      </div>
                      {isSelected && (
                        <span className="material-symbols-outlined text-[15px] check-mark">
                          check
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Export CSV button */}
          <button
            type="button"
            disabled={visibleOrders.length === 0}
            aria-label="Export CSV"
            title="Export CSV"
            onClick={handleExportCsv}
            className="h-9 w-9 bg-[#5C3D26] hover:bg-[#3B2A1E] text-[#FFFFFF] rounded-lg transition-all flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">download</span>
          </button>
        </div>
      </div>

      {/* Orders Table */}
      {collectSuccessMsg && (
        <div
          role="status"
          data-testid="dashboard-collect-success"
          className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#3F6B3A]/30 bg-[#EEF3E8] px-3 py-2 text-xs font-semibold text-[#3F6B3A]"
        >
          <span>{collectSuccessMsg}</span>
          <button
            type="button"
            onClick={() => setCollectSuccessMsg(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#FAF3E6] text-[#7A6A5A] font-label-sm text-[11px] uppercase tracking-wider border-b border-[#E4D8C3]">
            <tr>
              <th className="py-3 px-space-md font-bold">Date (IST)</th>
              <th className="py-3 px-space-md font-bold">Time (IST)</th>
              <th className="py-3 px-space-md font-bold">Order ID</th>
              <th className="py-3 px-space-md font-bold">Items</th>
              <th className="py-3 px-space-md font-bold text-right">Before Tax</th>
              <th className="py-3 px-space-md font-bold text-right">After Tax</th>
              <th className="py-3 px-space-md font-bold">Payment</th>
              <th className="py-3 px-space-md font-bold text-center">Status</th>
              <th className="py-3 px-space-md font-bold text-center">Refund Status</th>
              <th className="py-3 px-space-md font-bold text-center">Action</th>
            </tr>
          </thead>
          <tbody
            id="orderTableBody"
            className="divide-y divide-[#E4D8C3]/60 text-xs font-body-md text-[#3B2A1E]"
          >
            {showTableSkeleton || ordersQuery.isPending ? (
              <DashboardOrdersTableRowsSkeleton rows={Math.min(pageSize, 10)} />
            ) : ordersQuery.isError ? (
              <tr id="orderErrorStateRow">
                <td className="py-8 px-space-md text-center" colSpan={10}>
                  <div className="flex flex-col items-center justify-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-[#B91C1C]">
                      error_outline
                    </span>
                    <span className="text-sm font-semibold text-[#B91C1C]">
                      {getOrdersErrorMessage(ordersQuery.error)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void ordersQuery.refetch()}
                      className="mt-1 px-4 py-1.5 bg-[#5C3D26] text-white text-xs font-bold rounded-lg shadow-sm cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                </td>
              </tr>
            ) : visibleOrders.length === 0 ? (
              <tr id="orderEmptyStateRow">
                <td className="py-8 px-space-md text-center" colSpan={10}>
                  <div className="flex flex-col items-center justify-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-[#7A6A5A]/70">
                      search_off
                    </span>
                    <span className="text-sm font-semibold text-[#7A6A5A]">
                      No orders found.
                    </span>
                    <span className="text-xs text-[#7A6A5A]/60">
                      Try clearing the search query or switching status filter to &apos;All Statuses&apos;.
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              sessionGroups.map((group) => {
                const isGroupSummary = group.orders.length > 1;
                const order = group.primaryOrder;
                const isCancelled = order.status === "CANCELLED";
                const statusBadge = getOrderStatusBadge(
                  order.status,
                  order.kitchenStatus,
                );
                const paymentBadge = getPaymentStatusBadge(order.paymentStatus);
                const paymentMethod = resolveOrderPaymentMethod(order.paymentMethod);
                const methodBadge = paymentMethod
                  ? PAYMENT_METHOD_BADGE[paymentMethod]
                  : null;
                const isDineInOrder = Boolean(
                  order.chairCode ||
                    order.tableCode ||
                    order.orderSource === "QR_CUSTOMER" ||
                    order.orderSource === "WAITER",
                );
                const isServed =
                  order.kitchenStatus?.toUpperCase() === "SERVED";
                const canCollectPayment =
                  !isGroupSummary &&
                  order.status === "OPEN" &&
                  order.paymentStatus !== "PAID" &&
                  (!isDineInOrder || isServed);
                const displayChair = order.chairCode || order.tableCode;
                const rowCustomerName =
                  (isGroupSummary ? group.customerName : order.customerName?.trim()) ||
                  null;
                const rowSubtotal = isGroupSummary ? group.totalSubtotal : order.subtotal;
                const rowGrandTotal = isGroupSummary ? group.totalGrandTotal : order.grandTotal;
                const rowPaidAmount = isGroupSummary
                  ? Number(
                      group.orders
                        .reduce((sum, o) => sum + (o.paidAmount ?? 0), 0)
                        .toFixed(2),
                    )
                  : Number((order.paidAmount ?? 0).toFixed(2));
                const rowBalanceDue = Math.max(
                  0,
                  Number((rowGrandTotal - rowPaidAmount).toFixed(2)),
                );
                const rowItemsSummary = isGroupSummary
                  ? summarizeOrdersItems(group.orders)
                  : summarizeItems(order);

                return (
                  <tr
                    key={isGroupSummary ? `group-${group.key}` : order.id}
                    data-order-id={order.id}
                    data-status={order.status}
                    data-testid={
                      isGroupSummary
                        ? `order-session-row-${group.key}`
                        : `order-row-${order.id}`
                    }
                    onClick={() => {
                      if (isGroupSummary && onSelectSession) {
                        onSelectSession(group.orders);
                      } else {
                        onSelectOrder?.(order.id);
                      }
                    }}
                    className={`order-table-row transition-colors cursor-pointer ${
                      isCancelled
                        ? "bg-[#FAF3E6]/35 hover:bg-[#FAF3E6]/60"
                        : "hover:bg-[#FAF3E6]/60"
                    }`}
                  >
                    <td className="py-3 px-space-md whitespace-nowrap font-medium">
                      {formatIstDate(order.createdAt)}
                    </td>
                    <td className="py-3 px-space-md whitespace-nowrap text-[#7A6A5A]">
                      {formatIstTime(order.createdAt)}
                    </td>
                    <td
                      className={`py-3 px-space-md whitespace-nowrap font-ticket-mono font-bold ${
                        isCancelled ? "text-[#5E5042]" : "text-[#5C3D26]"
                      }`}
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>
                          {isGroupSummary
                            ? `Chair ${group.chairCode} (${group.orders.length} rounds)`
                            : order.orderNumber}
                        </span>
                        {order.orderSource === "QR_CUSTOMER" && (
                          <span
                            data-testid={`order-source-badge-${order.id}`}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#EEF3E8] border border-[#3F6B3A]/25 font-sans text-[10px] font-bold uppercase tracking-wide text-[#3F6B3A]"
                          >
                            QR
                          </span>
                        )}
                        {displayChair && (
                          <span
                            data-testid={`order-table-badge-${order.id}`}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FAF3E6] border border-[#E4D8C3] font-sans text-[10px] font-bold text-[#5C3D26]"
                          >
                            {displayChair}
                          </span>
                        )}
                        {rowCustomerName && (
                          <span
                            data-testid={`order-customer-name-${order.id}`}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FFF8EC] border border-[#E5D3BC] font-sans text-[10px] font-semibold text-[#6F4E37]"
                          >
                            {rowCustomerName}
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`py-3 px-space-md font-medium ${
                        isCancelled ? "text-[#5E5042]" : "text-[#3B2A1E]"
                      }`}
                    >
                      {rowItemsSummary}
                    </td>
                    <td
                      className={`py-3 px-space-md whitespace-nowrap text-right font-ticket-mono tabular-nums ${
                        isCancelled
                          ? "line-through text-[#5E5042]"
                          : "text-[#7A6A5A]"
                      }`}
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(rowSubtotal)}
                    </td>
                    <td
                      data-testid={`order-grand-total-${order.id}`}
                      className={`py-3 px-space-md whitespace-nowrap text-right font-ticket-mono font-bold tabular-nums ${
                        isCancelled
                          ? "line-through text-[#5E5042]"
                          : "text-[#3B2A1E]"
                      }`}
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {formatInr(rowGrandTotal)}
                      {order.paymentStatus === "PARTIAL" && rowPaidAmount > 0 ? (
                        <div className="text-[10.5px] font-semibold text-[#15803D] leading-tight mt-0.5 whitespace-nowrap">
                          Paid {formatInr(rowPaidAmount)} · Due {formatInr(rowBalanceDue)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 px-space-md whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          data-testid={`order-payment-status-${order.id}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold tracking-wide shrink-0 whitespace-nowrap ${paymentBadge.container}`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: paymentBadge.dot }}
                          />
                          {paymentBadge.label}
                        </span>
                        {methodBadge && (
                          <span
                            className={`inline-flex items-center gap-space-xs px-2 py-0.5 rounded border text-[11px] font-bold tracking-wide shrink-0 whitespace-nowrap ${methodBadge.container}`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: methodBadge.dot }}
                            />
                            {methodBadge.label}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-space-md whitespace-nowrap text-center">
                      <span
                        data-testid={`order-status-badge-${order.id}`}
                        title={isCancelled && order.cancelReason ? order.cancelReason : undefined}
                        className={`inline-flex items-center gap-space-xs px-2.5 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 whitespace-nowrap ${statusBadge.container}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusBadge.dot}`}
                        />
                        {statusBadge.label}
                      </span>
                    </td>
                    <td className="py-3 px-space-md whitespace-nowrap text-center">
                      {(() => {
                        const refundSummary = resolveOrderRefundSummary(order);
                        if (refundSummary.kind === "not-applicable") {
                          return <span className="text-[#7A6A5A]">—</span>;
                        }
                        const badgeClasses =
                          refundSummary.kind === "refunded"
                            ? "bg-[#EAF3EA] text-[#2F5B2B] border-[#BBD6BB]"
                            : refundSummary.kind === "no-refund"
                              ? "bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]"
                              : "bg-[#FAF3E6] text-[#5E5042] border-[#E4D8C3]";
                        return (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span
                              data-testid={`order-refund-status-${order.id}`}
                              title={refundSummary.label}
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 whitespace-nowrap ${badgeClasses}`}
                            >
                              {refundSummary.shortLabel}
                            </span>
                            {refundSummary.kind === "refunded" &&
                              refundSummary.refundedAmount > 0 && (
                                <span
                                  className="font-ticket-mono text-[10px] text-[#2F5B2B] tabular-nums"
                                  style={{ fontFamily: "'JetBrains Mono', monospace" }}
                                >
                                  {formatInr(refundSummary.refundedAmount)}
                                </span>
                              )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-space-md whitespace-nowrap text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        {canCollectPayment && (
                          <button
                            type="button"
                            data-testid={`collect-payment-btn-${order.id}`}
                            disabled={!isOnline}
                            onClick={(e) => {
                              e.stopPropagation();
                              setCollectMethod("UPI");
                              setCollectCashTendered("");
                              setCollectReference("");
                              setCollectLiveUpiUri(null);
                              setCollectError(null);
                              setCollectOrder(order);
                              syncCollectSelection(order.id, "UPI");
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#3F6B3A] hover:bg-[#284724] text-white text-[11px] font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Collect Payment
                          </button>
                        )}
                        <button
                          type="button"
                          data-order-id={order.id}
                          aria-label={`View order ${order.orderNumber}`}
                          title="View Order Check"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isGroupSummary && onSelectSession) {
                              onSelectSession(group.orders);
                            } else {
                              onSelectOrder?.(order.id);
                            }
                          }}
                          className="view-order-btn w-7 h-7 rounded hover:bg-[#FAF3E6] text-[#7A6A5A] hover:text-[#5C3D26] inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8B5E3C]"
                        >
                          <span className="material-symbols-outlined text-[18px]">
                            visibility
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-5 py-3.5 border-t border-[#E4D8C3] flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 text-xs text-[#7A6A5A]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 shrink-0">
          <div className="whitespace-nowrap">
            Showing{" "}
            <span className="font-bold text-[#3B2A1E]" id="paginationShowingRange">
              {totalElements > 0 ? `${rangeStart}–${rangeEnd}` : "0"}
            </span>{" "}
            of{" "}
            <span className="font-bold text-[#3B2A1E]" id="paginationTotalCount">
              {totalElements}
            </span>{" "}
            recorded transactions
          </div>
          <label className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              className="h-7 px-2 rounded border border-[#E4D8C3] bg-[#FAF3E6] text-[#3B2A1E] font-semibold text-xs cursor-pointer"
            >
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={currentPage <= 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-2.5 py-1 rounded border border-[#E4D8C3] bg-[#FAF3E6] hover:bg-[#FFFDF8] text-[#7A6A5A] hover:text-[#3B2A1E] transition-colors cursor-pointer text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8B5E3C]"
          >
            Previous
          </button>
          {buildPaginationItems(currentPage, totalPages).map((item, idx) => {
            if (item === "ellipsis") {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  aria-hidden="true"
                  className="px-1.5 text-xs font-semibold text-[#7A6A5A] select-none"
                >
                  …
                </span>
              );
            }
            const isActive = item === currentPage;
            return (
              <button
                key={item}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => setPage(item)}
                className={`min-w-7 h-7 px-1.5 rounded text-xs tabular-nums transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8B5E3C] ${
                  isActive
                    ? "bg-[#5C3D26] text-[#FFFFFF] font-bold shadow-sm"
                    : "border border-[#E4D8C3] bg-[#FFFDF8] hover:bg-[#FAF3E6] text-[#3B2A1E] font-semibold"
                }`}
              >
                {item + 1}
              </button>
            );
          })}
          <button
            type="button"
            disabled={currentPage + 1 >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="px-2.5 py-1 rounded border border-[#E4D8C3] bg-[#FAF3E6] hover:bg-[#FFFDF8] text-[#7A6A5A] hover:text-[#3B2A1E] transition-colors cursor-pointer text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8B5E3C]"
          >
            Next
          </button>
        </div>
      </div>

      <PopupModal
        isOpen={Boolean(collectOrder)}
        onClose={() => {
          if (!collectPaymentMutation.isPending) {
            closeCollectModal(collectOrder);
          }
        }}
        title={
          collectOrder
            ? `Collect Payment · ${collectOrder.orderNumber}`
            : "Collect Payment"
        }
        headerMeta={
          collectOrder ? (
            <span className="rounded-full border border-[#E4D8C3] bg-[#FAF3E6] px-2.5 py-0.5 text-xs font-semibold text-[#5C3D26]">
              {formatInr(
                Math.max(
                  0,
                  Number(
                    (
                      collectOrder.balanceDue ??
                      collectOrder.grandTotal - (collectOrder.paidAmount ?? 0)
                    ).toFixed(2),
                  ),
                ),
              )}
              {collectOrder.chairCode || collectOrder.tableCode
                ? ` · ${collectOrder.chairCode ?? collectOrder.tableCode}`
                : ""}
            </span>
          ) : undefined
        }
        size="lg"
      >
        {collectOrder && (() => {
          const collectDue = Math.max(
            0,
            Number(
              (
                collectOrder.balanceDue ??
                collectOrder.grandTotal - (collectOrder.paidAmount ?? 0)
              ).toFixed(2),
            ),
          );
          const parsedCash = Number.parseFloat(collectCashTendered);
          const cashAmount = Number.isFinite(parsedCash) ? parsedCash : 0;
          const cashShort =
            collectMethod === "CASH" && cashAmount < collectDue
              ? Number((collectDue - cashAmount).toFixed(2))
              : 0;
          const cashChange =
            collectMethod === "CASH" && cashAmount > collectDue
              ? Number((cashAmount - collectDue).toFixed(2))
              : 0;
          return (
            <div data-testid="collect-payment-modal" className="max-h-[80dvh] min-h-[460px] flex flex-col overflow-hidden">
              <WaiterTabletPaymentPanel
                tableCode={
                  collectOrder.chairCode ??
                  collectOrder.tableCode ??
                  collectOrder.orderNumber
                }
                chairCodeForSplit={
                  collectOrder.chairCode ??
                  collectOrder.tableCode ??
                  undefined
                }
                paymentOrders={[collectOrder]}
                paymentTotal={collectDue}
                paymentSubtotal={collectOrder.subtotal}
                paymentDiscountTotal={collectOrder.discountTotal}
                paymentTaxTotal={collectOrder.taxTotal}
                paymentPaidTotal={collectOrder.paidAmount ?? 0}
                hasOutstandingOrders={collectDue > 0}
                paymentMode={collectMethod}
                onPaymentModeChange={(mode) => {
                  setCollectMethod(mode);
                  setCollectError(null);
                  syncCollectSelection(collectOrder.id, mode);
                }}
                paymentRef={collectReference}
                onPaymentRefChange={setCollectReference}
                cashTendered={collectCashTendered}
                onCashTenderedChange={setCollectCashTendered}
                cashShort={cashShort}
                cashChange={cashChange}
                upiQrUri={collectLiveUpiUri}
                paymentError={collectError}
                isSubmitting={collectPaymentMutation.isPending}
                canConfirm={
                  isOnline &&
                  !collectPaymentMutation.isPending &&
                  collectDue > 0 &&
                  (collectMethod !== "CASH" || cashShort === 0)
                }
                onBack={() => closeCollectModal(collectOrder)}
                onConfirm={() => collectPaymentMutation.mutate(collectOrder)}
              />
            </div>
          );
        })()}
      </PopupModal>
    </div>
  );
}

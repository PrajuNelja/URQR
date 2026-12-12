import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  CreditCard,
  LayoutGrid,
  PlusCircle,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { DashboardOrderDrawer } from "../../components/Dashboard/DashboardOrderDrawer";
import { TablesModal } from "../../components/Dashboard/TablesModal";
import { VirtualKeyboard } from "../../components/Keyboard/VirtualKeyboard";
import { PosLayoutContext } from "../../components/Layout/PosLayoutContext";
import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useKitchenRealtime } from "../Kitchen/Hooks/useKitchenRealtime";
import { useCentrifugo } from "./Hooks/useCentrifugo";
import { useNetworkStatus } from "./Hooks/useNetworkStatus";
import { formatInr } from "./Types/Orders";
import {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  getKitchenStatusBadge,
  getOrderSourceMeta,
  getPaymentStatusBadge,
  loadTableChairMap,
  matchesFloorFilter,
  resolveTableChairConfig,
  type FloorFilterTab,
  type TableChairConfig,
} from "../Waiter/floorStatusConfig";
import {
  WAITER_LIVE_TABLES_KEY,
  extractWaiterApiErrorMessage,
  fetchLiveTables,
  type LiveTableStatusDto,
} from "../Waiter/waiterApi";

export interface TablesTrackerPageProps {
  enableRealtime?: boolean;
  onViewInBilling?: (table: LiveTableStatusDto) => void;
}

export function TablesTrackerPage({
  enableRealtime = true,
  onViewInBilling,
}: TablesTrackerPageProps) {
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const tenantId = useAuthStore((state) => state.tenantId);
  const accessToken = useAuthStore((state) => state.accessToken);
  const isOnline = useNetworkStatus();
  const centrifugoStatus = useCentrifugoStore((state) => state.status);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<FloorFilterTab>("ALL");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tablesModalOpen, setTablesModalOpen] = useState(false);
  const [chairMap, setChairMap] = useState<Record<string, TableChairConfig>>(() =>
    loadTableChairMap(tenantId),
  );

  useEffect(() => {
    const syncChairs = () => setChairMap(loadTableChairMap(tenantId));
    syncChairs();
    window.addEventListener("storage", syncChairs);
    window.addEventListener("focus", syncChairs);
    return () => {
      window.removeEventListener("storage", syncChairs);
      window.removeEventListener("focus", syncChairs);
    };
  }, [tenantId]);

  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchInputRef,
      isKeyboardOpen: keyboardOpen,
      onToggleKeyboard: () => setKeyboardOpen((open) => !open),
      onClearSearch: () => setSearchQuery(""),
      pathname: "/pos/tables",
    }),
    [searchQuery, keyboardOpen],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && keyboardOpen) {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardOpen]);

  const invalidateLiveTables = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
  }, [queryClient]);

  const realtimeEnabled = Boolean(enableRealtime && accessToken && tenantId);
  const isRealtimeConnected = centrifugoStatus === "connected";

  useCentrifugo({
    enabled: realtimeEnabled,
    onOrder: invalidateLiveTables,
    onOrderPaid: invalidateLiveTables,
    onOrderStatusChanged: invalidateLiveTables,
  });

  useKitchenRealtime({
    enabled: realtimeEnabled,
    onKitchenEvent: invalidateLiveTables,
    onOrderCancelled: invalidateLiveTables,
    onReconnect: invalidateLiveTables,
  });

  const liveTablesQuery = useQuery({
    queryKey: [...WAITER_LIVE_TABLES_KEY, tenantId ?? "anon"],
    queryFn: ({ signal }) => fetchLiveTables(signal),
    refetchInterval: realtimeEnabled && !isRealtimeConnected ? 10_000 : false,
  });

  const liveTables = useMemo(
    () => liveTablesQuery.data ?? [],
    [liveTablesQuery.data],
  );

  const kpis = useMemo(() => {
    let free = 0;
    let cooking = 0;
    let ready = 0;
    let billDue = 0;

    for (const table of liveTables) {
      if (table.floorState === "FREE") free += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
        cooking += 1;
      } else if (table.floorState === "READY") ready += 1;
      else if (table.floorState === "BILL_DUE") billDue += 1;
    }

    return {
      total: liveTables.length,
      free,
      cooking,
      ready,
      billDue,
    };
  }, [liveTables]);

  const countByFilterTab: Record<FloorFilterTab, number> = {
    ALL: kpis.total,
    FREE: kpis.free,
    COOKING: kpis.cooking,
    READY: kpis.ready,
    BILL_DUE: kpis.billDue,
    CALLS: 0,
  };

  const filteredTables = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return liveTables.filter((table) => {
      if (!matchesFloorFilter(table.floorState, filterTab)) {
        return false;
      }
      if (needle) {
        const hay =
          `${table.tableCode} ${table.tableLabel} ${table.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [liveTables, filterTab, searchQuery]);

  const handleCollectPayment = (table: LiveTableStatusDto) => {
    if (!table.orderId) return;
    setSelectedOrderId(table.orderId);
    setDrawerOpen(true);
  };

  const handleViewOrAddInBilling = (table: LiveTableStatusDto) => {
    if (onViewInBilling) {
      onViewInBilling(table);
      return;
    }
    void navigate({
      to: "/pos/billing",
      search: { tableCode: table.tableCode } as never,
    });
  };

  return (
    <>
      <div
        data-testid="pos-tables-tracker-page"
        className="flex flex-col w-full min-w-0 max-w-full overflow-x-hidden px-[16px] sm:px-[24px] py-5 gap-5 bg-[#F5EEE0] dark:bg-[#1B1511] text-[#3B2A1E] dark:text-[#F5EEE0] min-h-full"
      >
        {/* Top Page Title & Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#8B5E3C]">
              Live Floor Operations
            </p>
            <h1
              className="text-2xl sm:text-3xl font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tracking-tight"
              style={{ fontFamily: "Newsreader, Georgia, serif" }}
            >
              Live Tables Tracker
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] px-3 text-xs font-medium text-[#7A6A5A] dark:text-[#BFAEA0] shadow-xs">
              <span
                className={`h-2 w-2 rounded-full ${
                  !isOnline
                    ? "bg-[#B91C1C]"
                    : isRealtimeConnected
                      ? "bg-[#3F6B3A]"
                      : "bg-[#B45309]"
                }`}
              />
              <span>
                {!isOnline
                  ? "Offline"
                  : isRealtimeConnected
                    ? "Realtime Sync Active"
                    : "Sync Ready"}
              </span>
            </div>

            <button
              type="button"
              onClick={invalidateLiveTables}
              aria-label="Refresh live tables"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] px-3 text-xs font-bold text-[#5C3D26] dark:text-[#F5EEE0] hover:bg-[#FAF3E6] cursor-pointer shadow-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  liveTablesQuery.isFetching ? "animate-spin" : ""
                }`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="tracker-manage-qr-btn"
              onClick={() => setTablesModalOpen(true)}
              leftIcon={<QrCode size={16} className="w-[16px] h-[16px]" aria-hidden="true" />}
              className="!h-10 !rounded-lg !bg-[#5C3D26] hover:!bg-[#4A301E]"
            >
              Manage Table QR
            </Button>
          </div>
        </div>

        {/* Top KPI Strip (5 Cards) */}
        <section
          aria-label="Live floor summary"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
        >
          <div className="rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] p-[16px] shadow-xs flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
                Total Tables
              </span>
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[#E4D8C3] bg-[#FAF3E6] text-[#8B5E3C]">
                <LayoutGrid size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </span>
            </div>
            <span
              data-testid="kpi-total-tables"
              className="font-mono text-2xl font-bold text-[#3B2A1E] dark:text-[#F5EEE0] tabular-nums"
            >
              {kpis.total}
            </span>
          </div>

          <div className="rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] p-[16px] shadow-xs flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
                Free
              </span>
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[#D9CDB8] bg-[#FAF3E6] text-[#5C3D26]">
                <CheckCircle2 size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </span>
            </div>
            <span
              data-testid="kpi-free-tables"
              className="font-mono text-2xl font-bold text-[#5C3D26] dark:text-[#F5EEE0] tabular-nums"
            >
              {kpis.free}
            </span>
          </div>

          <div className="rounded-xl border border-[#F3C68F] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] p-[16px] shadow-xs flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
                Cooking
              </span>
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[#F3C68F] bg-[#FDF1E1] text-[#B45309]">
                <ChefHat size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </span>
            </div>
            <span
              data-testid="kpi-cooking-tables"
              className="font-mono text-2xl font-bold text-[#B45309] tabular-nums"
            >
              {kpis.cooking}
            </span>
          </div>

          <div className="rounded-xl border border-[#A7D7A2] dark:border-[#2F5E2D] bg-[#FFFDF8] dark:bg-[#251D17] p-[16px] shadow-xs flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
                Ready to Serve
              </span>
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[#A7D7A2] bg-[#EEF3E8] text-[#3F6B3A]">
                <BellRing size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </span>
            </div>
            <span
              data-testid="kpi-ready-tables"
              className="font-mono text-2xl font-bold text-[#3F6B3A] tabular-nums"
            >
              {kpis.ready}
            </span>
          </div>

          <div className="rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FFFDF8] dark:bg-[#251D17] p-[16px] shadow-xs flex flex-col justify-between gap-2 col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6A5A] dark:text-[#BFAEA0]">
                Bill Due
              </span>
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg border border-[#FCA5A5] bg-[#FEE2E2] text-[#B91C1C]">
                <Receipt size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </span>
            </div>
            <span
              data-testid="kpi-bill-due-tables"
              className="font-mono text-2xl font-bold text-[#B91C1C] tabular-nums"
            >
              {kpis.billDue}
            </span>
          </div>
        </section>

        {/* Status Filter Tabs + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] p-3 shadow-xs">
          <div
            role="tablist"
            aria-label="Filter tables by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {FLOOR_FILTER_TABS.filter((tab) => tab.key !== "CALLS").map((tab) => {
              const isActive = filterTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFilterTab(tab.key)}
                  className={`min-h-[38px] px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isActive
                      ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                      : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
                  }`}
                >
                  <span>{tab.label}</span>{" "}
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? "text-white/85" : "text-[#7A6A5A]"
                    }`}
                  >
                    {countByFilterTab[tab.key]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-[280px]">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[16px] h-[16px] text-[#7A6A5A]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search table code or order #..."
              aria-label="Search tables by code or order number"
              className="w-full h-10 rounded-lg border border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6]/60 dark:bg-[#1F1813] pl-[36px] pr-[32px] text-xs font-medium text-[#3B2A1E] dark:text-[#F5EEE0] placeholder:text-[#7A6A5A] focus:bg-[#FFFDF8] focus:border-[#8B5E3C] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear table search"
                className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center text-[#7A6A5A] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Floor Tables Grid (4-col at Desktop 1280x800) */}
        {liveTablesQuery.isPending ? (
          <div
            data-testid="pos-tables-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-[16px] animate-pulse"
            role="status"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <div
                key={idx}
                className="h-52 rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8]"
              />
            ))}
          </div>
        ) : liveTablesQuery.isError ? (
          <div className="rounded-2xl border border-[#FCA5A5] bg-[#FFFDF8] p-[32px] text-center flex flex-col items-center gap-3">
            <p className="text-sm font-semibold text-[#B91C1C]">
              {extractWaiterApiErrorMessage(
                liveTablesQuery.error,
                "Failed to load live floor tables.",
              )}
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void liveTablesQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : filteredTables.length === 0 ? (
          <div
            data-testid="pos-tables-grid"
            className="rounded-2xl border border-dashed border-[#D9CDB8] bg-[#FFFDF8] dark:bg-[#251D17] p-10 text-center"
          >
            <p className="text-sm font-bold text-[#5C3D26] dark:text-[#F5EEE0]">
              No dining tables match your current filter.
            </p>
            <p className="mt-1 text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
              Configure tables in Manage Table QR or adjust the status filter.
            </p>
          </div>
        ) : (
          <div
            data-testid="pos-tables-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-[16px]"
          >
            {filteredTables.map((table) => {
              const stateMeta = FLOOR_STATE_META[table.floorState];
              const sourceMeta = getOrderSourceMeta(table.orderSource);
              const kitchenMeta = getKitchenStatusBadge(table.kitchenStatus);
              const paymentMeta = getPaymentStatusBadge(table.paymentStatus);
              const hasActiveOrder =
                Boolean(table.orderId) && table.floorState !== "FREE";
              const canCollectPayment =
                hasActiveOrder && table.paymentStatus !== "PAID";
              const { chairs, occupiedChairs } = resolveTableChairConfig(
                table.tableCode,
                table.floorState,
                chairMap,
              );
              const topChairCount = Math.ceil(chairs / 2);
              const bottomChairCount = Math.floor(chairs / 2);

              return (
                <article
                  key={table.tableId}
                  data-testid={`pos-table-card-${table.tableCode}`}
                  className={`relative overflow-hidden rounded-2xl border bg-[#FFFDF9] dark:bg-[#251D17] pl-5 pr-[16px] py-[16px] shadow-xs hover:shadow-md flex flex-col justify-between gap-3.5 transition-all ${stateMeta.cardAccentClass}`}
                >
                  {/* Left Status Accent Stripe */}
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 w-1 ${stateMeta.stripeClass}`}
                  />

                  <div className="flex flex-col gap-3">
                    {/* Header Row: Code + Floor State */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2
                            className="text-xl font-bold text-[#2B1F17] dark:text-[#F5EEE0] leading-none"
                            style={{ fontFamily: "Newsreader, Georgia, serif" }}
                          >
                            {table.tableCode}
                          </h2>
                          {sourceMeta && (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
                            >
                              {sourceMeta.label}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] truncate">
                            {table.tableLabel}
                          </p>
                          <span
                            data-testid={`pos-table-seats-${table.tableCode}`}
                            className="px-1.5 py-0.5 rounded-md bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-mono font-bold text-[#5C3D26] dark:text-[#E6D8C8] tabular-nums shrink-0"
                          >
                            {occupiedChairs}/{chairs} seats • {chairs} Chairs
                          </span>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold shrink-0 ${stateMeta.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`}
                        />
                        <span>{stateMeta.label}</span>
                      </span>
                    </div>

                    {/* Architectural Seat Pips & Order Telemetry Tabletop */}
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="w-3/4 flex items-center justify-center gap-1.5">
                        {Array.from({ length: topChairCount }, (_, idx) => (
                          <span
                            key={idx}
                            aria-hidden="true"
                            className={`h-1.5 flex-1 max-w-[26px] rounded-full transition ${
                              idx < occupiedChairs
                                ? "bg-[#8A5634] dark:bg-[#B07C54]"
                                : "bg-[#E6DEC8] dark:bg-[#43352A]"
                            }`}
                          />
                        ))}
                      </div>

                      {hasActiveOrder ? (
                        <div
                          className={`w-full rounded-xl border p-3 flex flex-col gap-2 text-xs ${stateMeta.tabletopClass}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#2B1F17] dark:text-[#E6D8C8] truncate">
                              {table.orderNumber
                                ? `#${table.orderNumber}`
                                : table.orderId}
                            </span>
                            <span className="font-mono text-[11px] opacity-80 shrink-0">
                              {table.itemCount}{" "}
                              {table.itemCount === 1 ? "item" : "items"}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {kitchenMeta && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${kitchenMeta.badgeClass}`}
                              >
                                Kitchen: {kitchenMeta.label}
                              </span>
                            )}
                            {paymentMeta && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${paymentMeta.badgeClass}`}
                              >
                                {paymentMeta.label}
                              </span>
                            )}
                          </div>

                          <div className="pt-1.5 border-t border-black/10 dark:border-white/10 flex items-center justify-between">
                            <span className="text-[11px] font-semibold opacity-80">
                              Balance Due
                            </span>
                            <span className="font-mono text-sm font-extrabold tabular-nums">
                              {formatInr(table.balanceDue)}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="w-full rounded-xl border border-dashed border-[#D7CBB5] dark:border-[#43352A] bg-[#FAF3E6]/65 dark:bg-[#2E241C]/40 p-3 text-xs text-[#78695B] dark:text-[#BFAEA0]">
                          Table is currently free ({chairs} chairs) and ready for walk-in or QR guests.
                        </div>
                      )}

                      <div className="w-3/4 flex items-center justify-center gap-1.5">
                        {Array.from({ length: bottomChairCount }, (_, idx) => {
                          const seatIndex = topChairCount + idx;
                          return (
                            <span
                              key={idx}
                              aria-hidden="true"
                              className={`h-1.5 flex-1 max-w-[26px] rounded-full transition ${
                                seatIndex < occupiedChairs
                                  ? "bg-[#8A5634] dark:bg-[#B07C54]"
                                  : "bg-[#E6DEC8] dark:bg-[#43352A]"
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Direct Card Actions */}
                  <div className="flex flex-col gap-2 pt-1">
                    {canCollectPayment && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        fullWidth
                        data-testid="pos-table-collect-btn"
                        onClick={() => handleCollectPayment(table)}
                        leftIcon={
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                        }
                        className="!min-h-[38px] !rounded-xl !bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46] !text-white"
                      >
                        Collect Payment ({formatInr(table.balanceDue)})
                      </Button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleViewOrAddInBilling(table)}
                        className="min-h-[36px] px-2.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[11px] font-bold text-[#2B1F17] dark:text-[#F5EEE0] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <PlusCircle className="h-3.5 w-3.5 shrink-0 text-[#8A5634]" aria-hidden="true" />
                        <span>View / Add</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTablesModalOpen(true)}
                        className="min-h-[36px] px-2.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#FAF3E6] text-[11px] font-bold text-[#2B1F17] dark:text-[#F5EEE0] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <QrCode className="h-3.5 w-3.5 shrink-0 text-[#8A5634]" aria-hidden="true" />
                        <span>Manage QR</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {keyboardOpen && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label="Tables tracker touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={() => setSearchQuery("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}

      <DashboardOrderDrawer
        orderId={selectedOrderId}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedOrderId(null);
        }}
        onSettled={() => {
          invalidateLiveTables();
          setDrawerOpen(false);
          setSelectedOrderId(null);
        }}
      />

      <TablesModal
        isOpen={tablesModalOpen}
        onClose={() => setTablesModalOpen(false)}
      />
    </>
  );
}

export default TablesTrackerPage;

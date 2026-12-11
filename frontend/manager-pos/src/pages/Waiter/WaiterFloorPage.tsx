import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  Search,
  Utensils,
  WifiOff,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { useAuthStore } from "../../lib/authStore";
import { teardownCentrifugoSession } from "../../lib/centrifugo/centrifugoClient";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useHotelProfile } from "../../lib/useHotelProfile";
import { evaluateKitchenTimer } from "../Kitchen/Hooks/kitchenTimer";
import { useKitchenRealtime } from "../Kitchen/Hooks/useKitchenRealtime";
import { useCentrifugo } from "../Table_Management/Hooks/useCentrifugo";
import { useNetworkStatus } from "../Table_Management/Hooks/useNetworkStatus";
import { formatInr } from "../Table_Management/Types/Orders";
import {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  getOrderSourceMeta,
  matchesFloorFilter,
  type FloorFilterTab,
} from "./floorStatusConfig";
import { WaiterOrderSheet } from "./WaiterOrderSheet";
import {
  WAITER_LIVE_TABLES_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  extractWaiterApiErrorMessage,
  fetchLiveTables,
  fetchReadyKitchenTickets,
  markOrderServed,
  type LiveTableStatusDto,
  type WaiterKitchenTicket,
} from "./waiterApi";

export type WaiterTab = "tables" | "ready";

export interface WaiterFloorPageProps {
  enableRealtime?: boolean;
  onLogout?: () => void;
}

export function WaiterFloorPage({
  enableRealtime = true,
  onLogout,
}: WaiterFloorPageProps) {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const tenantId = useAuthStore((state) => state.tenantId);
  const accessToken = useAuthStore((state) => state.accessToken);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const { hotelName } = useHotelProfile();
  const isOnline = useNetworkStatus();
  const centrifugoStatus = useCentrifugoStore((state) => state.status);

  const [activeTab, setActiveTab] = useState<WaiterTab>("tables");
  const [filterTab, setFilterTab] = useState<FloorFilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTableCode, setSelectedTableCode] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const invalidateWaiterQueries = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY });
  }, [queryClient]);

  const realtimeEnabled = Boolean(enableRealtime && accessToken && tenantId);
  const isRealtimeConnected = centrifugoStatus === "connected";

  useCentrifugo({
    enabled: realtimeEnabled,
    onOrder: invalidateWaiterQueries,
    onOrderPaid: invalidateWaiterQueries,
    onOrderStatusChanged: invalidateWaiterQueries,
  });

  useKitchenRealtime({
    enabled: realtimeEnabled,
    onKitchenEvent: invalidateWaiterQueries,
    onOrderCancelled: invalidateWaiterQueries,
    onReconnect: invalidateWaiterQueries,
  });

  const liveTablesQuery = useQuery({
    queryKey: [...WAITER_LIVE_TABLES_KEY, tenantId ?? "anon"],
    queryFn: ({ signal }) => fetchLiveTables(signal),
    refetchInterval: realtimeEnabled && !isRealtimeConnected ? 10_000 : false,
  });

  const readyTicketsQuery = useQuery({
    queryKey: [...WAITER_READY_TICKETS_KEY, tenantId ?? "anon"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchReadyKitchenTickets(signal);
      } catch (err) {
        // Fallback cleanly to live-tables READY entries if /kitchen/orders is restricted
        const msg = extractWaiterApiErrorMessage(err);
        if (msg.toLowerCase().includes("permission")) {
          return [];
        }
        throw err;
      }
    },
    refetchInterval: realtimeEnabled && !isRealtimeConnected ? 10_000 : false,
  });

  const liveTables = useMemo(
    () => liveTablesQuery.data ?? [],
    [liveTablesQuery.data],
  );

  // Combine /kitchen/orders READY tickets with any READY tables from /tables/live
  const readyTickets = useMemo(() => {
    const byOrderId = new Map<string, WaiterKitchenTicket>();

    for (const ticket of readyTicketsQuery.data ?? []) {
      if (ticket.kitchenStatus === "READY") {
        byOrderId.set(ticket.id, ticket);
      }
    }

    for (const table of liveTables) {
      if (
        (table.floorState === "READY" || table.kitchenStatus === "READY") &&
        table.orderId &&
        !byOrderId.has(table.orderId)
      ) {
        byOrderId.set(table.orderId, {
          id: table.orderId,
          orderNumber: table.orderNumber ?? table.orderId,
          kitchenStatus: "READY",
          createdAt: table.createdAt ?? table.updatedAt ?? new Date().toISOString(),
          kitchenUpdatedAt: table.updatedAt ?? undefined,
          orderSource: table.orderSource,
          tableCode: table.tableCode,
          tableLabel: table.tableLabel,
          items: table.items.map((line, index) => ({
            id: line.id ?? `${table.orderId}-${index}`,
            menuItemId: line.menuItemId ?? undefined,
            name: line.name,
            quantity: line.quantity,
          })),
        });
      }
    }

    return Array.from(byOrderId.values());
  }, [liveTables, readyTicketsQuery.data]);

  const countsByFilter = useMemo(() => {
    const counts: Record<FloorFilterTab, number> = {
      ALL: liveTables.length,
      FREE: 0,
      COOKING: 0,
      READY: 0,
      BILL_DUE: 0,
    };
    for (const table of liveTables) {
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
        counts.COOKING += 1;
      } else if (table.floorState === "READY") counts.READY += 1;
      else if (table.floorState === "BILL_DUE") counts.BILL_DUE += 1;
    }
    return counts;
  }, [liveTables]);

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

  const selectedTable = useMemo<LiveTableStatusDto | null>(() => {
    if (!selectedTableCode) return null;
    return liveTables.find((t) => t.tableCode === selectedTableCode) ?? null;
  }, [liveTables, selectedTableCode]);

  const markServedMutation = useMutation({
    mutationFn: (orderId: string) => markOrderServed(orderId),
    onSuccess: async (ticket) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY }),
      ]);
      setToastMessage({
        kind: "success",
        text: `Order #${ticket.orderNumber} marked Served — Bill Due.`,
      });
      setActiveTab("tables");
    },
    onError: (err) => {
      setToastMessage({
        kind: "error",
        text: extractWaiterApiErrorMessage(err, "Unable to mark order as served."),
      });
    },
  });

  const handleLogout = () => {
    teardownCentrifugoSession();
    clearAuth();
    queryClient.clear();
    if (onLogout) {
      onLogout();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign("/login");
    }
  };

  return (
    <div
      data-testid="waiter-floor-page"
      className="min-h-dvh w-full max-w-full overflow-x-hidden bg-[#F5EEE0] dark:bg-[#1B1511] text-[#3B2A1E] dark:text-[#F5EEE0] flex flex-col"
    >
      {/* Sticky Top Header & 2-Tab Navigation */}
      <header className="sticky top-0 z-30 w-full bg-[#FFFDF8] dark:bg-[#251D17] border-b border-[#E4D8C3] dark:border-[#43352A] shadow-xs">
        <div className="mx-auto w-full max-w-[1280px] px-3 sm:px-5 pt-2.5 pb-2 flex flex-col gap-2.5">
          {/* Top Brand + Waiter Controls */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5C3D26] text-white shadow-xs">
                <Utensils className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1
                  className="text-base sm:text-lg font-bold text-[#3B2A1E] dark:text-[#F5EEE0] truncate leading-tight"
                  style={{ fontFamily: "Newsreader, Georgia, serif" }}
                >
                  {hotelName}
                </h1>
                <p className="text-[11px] font-medium text-[#7A6A5A] dark:text-[#BFAEA0] truncate">
                  {user?.name ? `${user.name} · Waiter Floor` : "Waiter Floor"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Live Sync / Offline Status Pill */}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                  !isOnline
                    ? "bg-[#FEE2E2] border-[#FCA5A5] text-[#B91C1C]"
                    : isRealtimeConnected
                      ? "bg-[#EEF3E8] border-[#A7D7A2] text-[#3F6B3A]"
                      : "bg-[#FAF3E6] border-[#E4D8C3] text-[#7A6A5A]"
                }`}
              >
                {!isOnline ? (
                  <>
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Offline</span>
                  </>
                ) : (
                  <>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isRealtimeConnected ? "bg-[#3F6B3A]" : "bg-[#B45309]"
                      }`}
                    />
                    <span>{isRealtimeConnected ? "Live" : "Sync"}</span>
                  </>
                )}
              </span>

              <button
                type="button"
                onClick={invalidateWaiterQueries}
                aria-label="Refresh floor tables"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] text-[#5C3D26] dark:text-[#F5EEE0] hover:bg-[#F2E5D2] cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${
                    liveTablesQuery.isFetching ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={handleLogout}
                aria-label="Logout"
                className="inline-flex min-h-[44px] px-2.5 sm:px-3 items-center gap-1.5 rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]/50 cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>

          {/* 2-Tab Navigation Bar */}
          <div
            role="tablist"
            aria-label="Waiter workspace views"
            className="grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="tab"
              data-testid="waiter-tab-tables"
              aria-selected={activeTab === "tables"}
              onClick={() => setActiveTab("tables")}
              className={`min-h-[44px] px-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeTab === "tables"
                  ? "bg-[#5C3D26] border-[#5C3D26] text-white shadow-xs"
                  : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
              }`}
            >
              <span>Tables</span>{" "}
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[11px] tabular-nums ${
                  activeTab === "tables"
                    ? "bg-white/20 text-white"
                    : "bg-[#FFFDF8] dark:bg-[#251D17] text-[#5C3D26] dark:text-[#E6D8C8] border border-[#E4D8C3]"
                }`}
              >
                {liveTables.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="waiter-tab-ready"
              aria-selected={activeTab === "ready"}
              onClick={() => setActiveTab("ready")}
              className={`min-h-[44px] px-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeTab === "ready"
                  ? "bg-[#3F6B3A] border-[#3F6B3A] text-white shadow-xs"
                  : readyTickets.length > 0
                    ? "bg-[#EEF3E8] border-[#3F6B3A]/45 text-[#284724] hover:border-[#3F6B3A]"
                    : "bg-[#FAF3E6] dark:bg-[#2E241C] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
              }`}
            >
              <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Ready to Serve</span>{" "}
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[11px] tabular-nums ${
                  activeTab === "ready"
                    ? "bg-white/20 text-white"
                    : readyTickets.length > 0
                      ? "bg-[#3F6B3A] text-white"
                      : "bg-[#FFFDF8] dark:bg-[#251D17] text-[#7A6A5A] border border-[#E4D8C3]"
                }`}
              >
                {readyTickets.length}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 min-w-0 px-3 sm:px-5 py-4 flex flex-col gap-3">
        {toastMessage && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 shadow-xs ${
              toastMessage.kind === "success"
                ? "bg-[#EEF3E8] border-[#A7D7A2] text-[#284724]"
                : "bg-[#FEE2E2] border-[#FCA5A5] text-[#B91C1C]"
            }`}
          >
            <span>{toastMessage.text}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              aria-label="Dismiss notification"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {activeTab === "tables" ? (
          <>
            {/* Filter Pills + Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
              <div
                role="group"
                aria-label="Filter tables by floor status"
                className="flex flex-wrap items-center gap-1.5"
              >
                {FLOOR_FILTER_TABS.map((tab) => {
                  const isActive = filterTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setFilterTab(tab.key)}
                      className={`min-h-[44px] px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isActive
                          ? "bg-[#5C3D26] border-[#5C3D26] text-white"
                          : "bg-[#FFFDF8] dark:bg-[#251D17] border-[#E4D8C3] dark:border-[#43352A] text-[#5C3D26] dark:text-[#F5EEE0] hover:border-[#8B5E3C]"
                      }`}
                    >
                      <span>{tab.label}</span>{" "}
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? "text-white/85" : "text-[#7A6A5A]"
                        }`}
                      >
                        {countsByFilter[tab.key]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-[240px] shrink-0">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7A6A5A]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Table or order #..."
                  aria-label="Search tables by code or order number"
                  className="w-full min-h-[44px] rounded-xl border border-[#E4D8C3] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] pl-9 pr-8 text-sm text-[#3B2A1E] dark:text-[#F5EEE0] placeholder:text-[#7A6A5A] focus:border-[#8B5E3C] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear table search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center text-[#7A6A5A] cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Responsive Split Layout: Mobile 1-col + Modal Sheet | Tablet 2-3 col + Persistent Side Panel */}
            <div className="flex flex-col md:flex-row md:items-start gap-4 min-w-0 flex-1">
              <section
                aria-label="Floor tables"
                className="flex-1 min-w-0 w-full"
              >
                {liveTablesQuery.isPending ? (
                  <div
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 animate-pulse"
                    role="status"
                    aria-busy="true"
                  >
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                      <div
                        key={idx}
                        className="h-32 rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8]"
                      />
                    ))}
                  </div>
                ) : liveTablesQuery.isError ? (
                  <div className="rounded-2xl border border-[#FCA5A5] bg-[#FFFDF8] p-6 text-center flex flex-col items-center gap-3">
                    <p className="text-sm font-semibold text-[#B91C1C]">
                      {extractWaiterApiErrorMessage(
                        liveTablesQuery.error,
                        "Unable to load live tables.",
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
                  <div className="rounded-2xl border border-dashed border-[#D9CDB8] bg-[#FFFDF8] dark:bg-[#251D17] p-8 text-center">
                    <p className="text-sm font-semibold text-[#5C3D26] dark:text-[#F5EEE0]">
                      No tables match this filter.
                    </p>
                    <p className="mt-1 text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                      Try selecting All tables or clearing your search.
                    </p>
                  </div>
                ) : (
                  <div
                    data-testid="waiter-tables-grid"
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
                  >
                    {filteredTables.map((table) => {
                      const stateMeta = FLOOR_STATE_META[table.floorState];
                      const sourceMeta = getOrderSourceMeta(table.orderSource);
                      const isSelected = selectedTableCode === table.tableCode;
                      const isFree = table.floorState === "FREE";

                      return (
                        <button
                          key={table.tableId}
                          type="button"
                          data-testid={`waiter-table-card-${table.tableCode}`}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedTableCode(table.tableCode)}
                          className={`w-full min-w-0 min-h-[124px] rounded-2xl border bg-[#FFFDF8] dark:bg-[#251D17] p-4 text-left flex flex-col justify-between gap-3 shadow-xs transition-all cursor-pointer ${
                            stateMeta.cardAccentClass
                          } ${
                            isSelected
                              ? "ring-2 ring-[#8B5E3C] ring-offset-2 ring-offset-[#F5EEE0]"
                              : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className="text-xl font-bold text-[#3B2A1E] dark:text-[#F5EEE0] leading-none"
                                  style={{ fontFamily: "Newsreader, Georgia, serif" }}
                                >
                                  {table.tableCode}
                                </span>
                                {sourceMeta && (
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
                                  >
                                    {sourceMeta.label}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-[#7A6A5A] dark:text-[#BFAEA0] truncate">
                                {table.tableLabel}
                              </p>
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

                          <div className="pt-2.5 border-t border-[#E4D8C3]/70 dark:border-[#43352A] flex items-center justify-between gap-2 text-xs min-w-0">
                            {isFree ? (
                              <>
                                <span className="text-[#7A6A5A] dark:text-[#BFAEA0] font-medium">
                                  Tap to take order
                                </span>
                                <span className="font-semibold text-[#8B5E3C]">
                                  + New Order
                                </span>
                              </>
                            ) : (
                              <>
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="font-mono font-bold text-[#5C3D26] dark:text-[#E6D8C8] truncate">
                                    {table.orderNumber
                                      ? `#${table.orderNumber}`
                                      : "Active"}
                                  </span>
                                  <span className="text-[#7A6A5A] dark:text-[#BFAEA0] shrink-0">
                                    · {table.itemCount}{" "}
                                    {table.itemCount === 1 ? "item" : "items"}
                                  </span>
                                </div>
                                <span className="font-mono font-bold text-sm text-[#3B2A1E] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                                  {formatInr(table.grandTotal)}
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <WaiterOrderSheet
                table={selectedTable}
                onClose={() => setSelectedTableCode(null)}
                onOrderSuccess={(msg) =>
                  setToastMessage({ kind: "success", text: msg })
                }
              />
            </div>
          </>
        ) : (
          /* 2) Ready to Serve Tab */
          <section
            aria-label="Ready to serve kitchen tickets"
            className="flex flex-col gap-3 min-w-0"
          >
            {readyTicketsQuery.isPending && readyTickets.length === 0 ? (
              <div
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 animate-pulse"
                role="status"
              >
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-44 rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8]"
                  />
                ))}
              </div>
            ) : readyTickets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D9CDB8] bg-[#FFFDF8] dark:bg-[#251D17] p-8 text-center flex flex-col items-center gap-2">
                <CheckCircle2
                  className="h-8 w-8 text-[#3F6B3A]"
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
                  No orders waiting to be served
                </p>
                <p className="text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                  When the kitchen marks an order Ready, it appears here immediately.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {readyTickets.map((ticket) => {
                  const isMutating =
                    markServedMutation.isPending &&
                    markServedMutation.variables === ticket.id;
                  const tableBadge =
                    ticket.tableCode ?? ticket.tableNumber ?? "Counter";
                  const sourceMeta = getOrderSourceMeta(
                    ticket.orderSource ?? null,
                  );
                  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);

                  return (
                    <article
                      key={ticket.id}
                      data-testid={`waiter-ready-card-${ticket.id}`}
                      className="rounded-2xl border-2 border-[#3F6B3A]/55 bg-[#FFFDF8] dark:bg-[#251D17] p-4 flex flex-col justify-between gap-3 shadow-sm"
                    >
                      <div className="flex flex-col gap-3">
                        <header className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E4D8C3] dark:border-[#43352A]">
                          <div className="min-w-0 flex flex-col gap-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#5C3D26] text-white font-mono text-xs font-bold">
                                {tableBadge}
                              </span>
                              <span className="font-mono text-xs font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
                                #{ticket.orderNumber}
                              </span>
                              {sourceMeta && (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
                                >
                                  {sourceMeta.label}
                                </span>
                              )}
                            </div>
                            {ticket.tableLabel && (
                              <span className="text-[11px] text-[#7A6A5A] dark:text-[#BFAEA0] truncate">
                                {ticket.tableLabel}
                              </span>
                            )}
                          </div>

                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#EEF3E8] border border-[#A7D7A2] text-[#284724] font-mono text-xs font-semibold tabular-nums shrink-0">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{timer.formatted}</span>
                          </span>
                        </header>

                        <ul className="divide-y divide-[#E4D8C3]/65 dark:divide-[#43352A]">
                          {ticket.items.map((item, idx) => (
                            <li
                              key={item.id ?? `${ticket.id}-${idx}`}
                              className="py-1.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2 text-sm"
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-semibold text-[#3B2A1E] dark:text-[#F5EEE0]">
                                  {item.name}
                                </span>
                                {item.notes && (
                                  <p className="text-[11px] text-[#7A6A5A]">
                                    Note: {item.notes}
                                  </p>
                                )}
                              </div>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FAF3E6] border border-[#E4D8C3] font-mono text-xs font-bold text-[#5C3D26] shrink-0 tabular-nums">
                                {item.quantity}×
                              </span>
                            </li>
                          ))}
                        </ul>

                        {ticket.notes && (
                          <p className="rounded-lg bg-[#FDF1E1] px-2.5 py-1.5 text-xs font-medium text-[#92400E]">
                            Note: {ticket.notes}
                          </p>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant="primary"
                        fullWidth
                        data-testid="waiter-mark-served-btn"
                        disabled={isMutating || markServedMutation.isPending}
                        isLoading={isMutating}
                        onClick={() => markServedMutation.mutate(ticket.id)}
                        leftIcon={
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        }
                        className="!min-h-[48px] !rounded-xl !bg-[#3F6B3A] hover:!bg-[#284724] !border-[#3F6B3A] !text-white"
                      >
                        {isMutating ? "Marking Served..." : "Mark Served"}
                      </Button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default WaiterFloorPage;

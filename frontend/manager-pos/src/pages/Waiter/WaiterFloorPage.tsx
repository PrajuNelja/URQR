import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  BookOpen,
  Check,
  ChefHat,
  ChevronRight,
  Clock,
  Eye,
  LayoutGrid,
  LogOut,
  RefreshCw,
  Search,
  Utensils,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { useAuthStore } from "../../lib/authStore";
import { teardownCentrifugoSession } from "../../lib/centrifugo/centrifugoClient";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { useHotelProfile } from "../../lib/useHotelProfile";
import { evaluateKitchenTimer } from "../Kitchen/Hooks/kitchenTimer";
import { updateKitchenItemStatus } from "../Kitchen/kitchenApi";
import { useKitchenRealtime } from "../Kitchen/Hooks/useKitchenRealtime";
import { useCentrifugo } from "../Table_Management/Hooks/useCentrifugo";
import { useNetworkStatus } from "../Table_Management/Hooks/useNetworkStatus";
import { formatInr } from "../Table_Management/Types/Orders";
import {
  FLOOR_FILTER_TABS,
  FLOOR_STATE_META,
  getOrderSourceMeta,
  loadTableChairMap,
  matchesFloorFilter,
  resolveTableChairConfig,
  saveTableChairMap,
  type CustomerCallItem,
  type FloorFilterTab,
  type TableChairConfig,
} from "./floorStatusConfig";
import { WaiterMenuView } from "./WaiterMenuView";
import { WaiterOrderSheet } from "./WaiterOrderSheet";
import {
  WAITER_LIVE_TABLES_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_TABLE_ORDERS_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_CUSTOMER_CALLS_KEY,
  attendCustomerCall,
  extractWaiterApiErrorMessage,
  fetchCustomerCalls,
  fetchLiveTables,
  fetchReadyKitchenTickets,
  getReadyKitchenItems,
  type LiveTableStatusDto,
  type WaiterKitchenTicket,
} from "./waiterApi";

export type WaiterTab = "tables" | "ready" | "calls";
export type WaiterMainView = "floor" | "menu";

interface SyncTickerEvent {
  timestamp: string;
  channel: string;
  summary: string;
}

function formatShiftClock(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function playReadyChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Ignore autoplay restrictions or headless test environments
  }
}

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

  const [activeMainView, setActiveMainView] = useState<WaiterMainView>("floor");
  const [activeTab, setActiveTab] = useState<WaiterTab>("tables");
  const [filterTab, setFilterTab] = useState<FloorFilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTableCode, setSelectedTableCode] = useState<string | null>(null);
  const [menuTargetTableCode, setMenuTargetTableCode] = useState<string | null>(
    null,
  );
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [chairMap, setChairMap] = useState<Record<string, TableChairConfig>>(() =>
    loadTableChairMap(tenantId),
  );
  const [lastSyncEvent, setLastSyncEvent] = useState<SyncTickerEvent | null>(
    null,
  );
  const [toastMessage, setToastMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevReadyCountRef = useRef<number | null>(null);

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
    void queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
  }, [queryClient]);

  const recordSyncEvent = useCallback(
    (channelSuffix: string, summary: string) => {
      setLastSyncEvent({
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        channel: `hotel:${tenantId ?? "tenant"}:${channelSuffix}`,
        summary,
      });
      invalidateWaiterQueries();
    },
    [invalidateWaiterQueries, tenantId],
  );

  const handleOrdersRealtimeEvent = useCallback(
    () => recordSyncEvent("orders", "Order update synced across floor"),
    [recordSyncEvent],
  );

  const handlePaymentRealtimeEvent = useCallback(
    () => recordSyncEvent("orders", "Payment recorded — table freed"),
    [recordSyncEvent],
  );

  const handleKitchenRealtimeEvent = useCallback(
    () => recordSyncEvent("kitchen", "Kitchen KOT ticket status updated"),
    [recordSyncEvent],
  );

  const realtimeEnabled = Boolean(enableRealtime && accessToken && tenantId);
  const isRealtimeConnected = centrifugoStatus === "connected";

  useCentrifugo({
    enabled: realtimeEnabled,
    onOrder: handleOrdersRealtimeEvent,
    onOrderPaid: handlePaymentRealtimeEvent,
    onOrderStatusChanged: handleOrdersRealtimeEvent,
  });

  useKitchenRealtime({
    enabled: realtimeEnabled,
    onKitchenEvent: handleKitchenRealtimeEvent,
    onOrderCancelled: handleOrdersRealtimeEvent,
    onReconnect: invalidateWaiterQueries,
  });

  const liveTablesQuery = useQuery({
    queryKey: [...WAITER_LIVE_TABLES_KEY, tenantId ?? "anon"],
    queryFn: ({ signal }) => fetchLiveTables(signal),
    refetchInterval: realtimeEnabled ? 2_000 : false,
  });

  const readyTicketsQuery = useQuery({
    queryKey: [...WAITER_READY_TICKETS_KEY, tenantId ?? "anon"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchReadyKitchenTickets(signal);
      } catch (err) {
        const msg = extractWaiterApiErrorMessage(err);
        if (msg.toLowerCase().includes("permission")) {
          return [];
        }
        throw err;
      }
    },
    refetchInterval: realtimeEnabled ? 2_000 : false,
  });

  const customerCallsQuery = useQuery({
    queryKey: [...WAITER_CUSTOMER_CALLS_KEY, tenantId ?? "anon"],
    queryFn: ({ signal }) => fetchCustomerCalls(signal),
    enabled: Boolean(accessToken && tenantId),
    refetchInterval: 5_000,
  });

  const customerCalls = useMemo<CustomerCallItem[]>(
    () =>
      (customerCallsQuery.data ?? []).map((call) => ({
        id: call.id,
        tableCode: call.tableCode,
        tableLabel: call.tableLabel,
        message: call.message,
        timestamp: new Date(call.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      })),
    [customerCallsQuery.data],
  );

  const liveTables = useMemo(
    () => liveTablesQuery.data ?? [],
    [liveTablesQuery.data],
  );

  const readyTickets = useMemo(() => {
    const byOrderId = new Map<string, WaiterKitchenTicket>();

    for (const ticket of readyTicketsQuery.data ?? []) {
      if (getReadyKitchenItems(ticket).length > 0) {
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
          createdAt:
            table.createdAt ?? table.updatedAt ?? new Date().toISOString(),
          kitchenUpdatedAt: table.updatedAt ?? undefined,
          orderSource: table.orderSource,
          tableCode: table.tableCode,
          tableLabel: table.tableLabel,
          items: table.items.map((line) => ({
            ...(line.id ? { id: line.id } : {}),
            menuItemId: line.menuItemId ?? undefined,
            name: line.name,
            quantity: line.quantity,
            kitchenStatus: "READY" as const,
          })),
        });
      }
    }

    const readyAt = (ticket: WaiterKitchenTicket) => {
      const itemTimes = getReadyKitchenItems(ticket)
        .map((item) => Date.parse(item.kitchenUpdatedAt ?? ""))
        .filter(Number.isFinite);
      const ticketTime = Date.parse(ticket.kitchenUpdatedAt ?? ticket.createdAt);
      return itemTimes.length > 0
        ? Math.max(...itemTimes)
        : Number.isFinite(ticketTime)
          ? ticketTime
          : 0;
    };

    return Array.from(byOrderId.values())
      .filter((ticket) => getReadyKitchenItems(ticket).length > 0)
      .sort((left, right) => readyAt(right) - readyAt(left));
  }, [liveTables, readyTicketsQuery.data]);

  const readyItemCount = useMemo(
    () =>
      readyTickets.reduce(
        (count, ticket) => count + getReadyKitchenItems(ticket).length,
        0,
      ),
    [readyTickets],
  );

  const updateChairConfig = useCallback(
    (
      tableCode: string,
      updater: (current: TableChairConfig) => TableChairConfig,
    ) => {
      const targetTable = liveTables.find((t) => t.tableCode === tableCode);
      setChairMap((prev) => {
        const current = resolveTableChairConfig(
          tableCode,
          targetTable?.floorState ?? "FREE",
          prev,
        );
        const next = { ...prev, [tableCode]: updater(current) };
        saveTableChairMap(tenantId, next);
        return next;
      });
    },
    [liveTables, tenantId],
  );

  const handleAdjustChairs = useCallback(
    (tableCode: string, delta: number) => {
      updateChairConfig(tableCode, (curr) => {
        const chairs = Math.max(2, Math.min(12, curr.chairs + delta));
        const occupiedChairIndexes = (curr.occupiedChairIndexes ?? [])
          .filter((index) => index < chairs);
        return {
          chairs,
          occupiedChairIndexes,
          occupiedChairs: occupiedChairIndexes.length,
        };
      });
    },
    [updateChairConfig],
  );

  const handleToggleChairSeat = useCallback(
    (tableCode: string, chairIndex: number) => {
      updateChairConfig(tableCode, (curr) => ({
        chairs: curr.chairs,
        occupiedChairIndexes: (curr.occupiedChairIndexes ?? [])
          .includes(chairIndex)
          ? (curr.occupiedChairIndexes ?? []).filter((index) => index !== chairIndex)
          : [...(curr.occupiedChairIndexes ?? []), chairIndex].sort((a, b) => a - b),
        occupiedChairs: (curr.occupiedChairIndexes ?? []).includes(chairIndex)
          ? Math.max(0, curr.occupiedChairs - 1)
          : Math.min(curr.chairs, curr.occupiedChairs + 1),
      }));
    },
    [updateChairConfig],
  );

  const handleVacateTable = useCallback(
    (tableCode: string) => {
      updateChairConfig(tableCode, (curr) => ({
        chairs: curr.chairs,
        occupiedChairs: 0,
        occupiedChairIndexes: [],
      }));
    },
    [updateChairConfig],
  );

  const attendCustomerCallMutation = useMutation({
    mutationFn: (callId: string) => attendCustomerCall(callId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
      setToastMessage({
        kind: "success",
        text: "Customer assistance call attended.",
      });
    },
    onError: (err) => {
      setToastMessage({
        kind: "error",
        text: extractWaiterApiErrorMessage(err, "Unable to attend customer call."),
      });
    },
  });

  const handleAttendCall = useCallback(
    (callId: string) => attendCustomerCallMutation.mutate(callId),
    [attendCustomerCallMutation],
  );

  const callsByTableCode = useMemo(() => {
    const map = new Map<string, CustomerCallItem>();
    for (const call of customerCalls) {
      if (!map.has(call.tableCode)) {
        map.set(call.tableCode, call);
      }
    }
    return map;
  }, [customerCalls]);

  const countsByFilter = useMemo(() => {
    const counts: Record<FloorFilterTab, number> = {
      ALL: liveTables.length,
      FREE: 0,
      COOKING: 0,
      READY: 0,
      BILL_DUE: 0,
      CALLS: 0,
    };
    for (const table of liveTables) {
      if (callsByTableCode.has(table.tableCode)) {
        counts.CALLS += 1;
      }
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (
        table.floorState === "COOKING" ||
        table.floorState === "OCCUPIED"
      ) {
        counts.COOKING += 1;
      } else if (table.floorState === "READY") counts.READY += 1;
      else if (table.floorState === "BILL_DUE") counts.BILL_DUE += 1;
    }
    return counts;
  }, [liveTables, callsByTableCode]);

  const filteredTables = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return liveTables.filter((table) => {
      const hasCall = callsByTableCode.has(table.tableCode);
      if (!matchesFloorFilter(table.floorState, filterTab, hasCall)) {
        return false;
      }
      if (needle) {
        const hay =
          `${table.tableCode} ${table.tableLabel} ${table.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [liveTables, callsByTableCode, filterTab, searchQuery]);

  const selectedTable = useMemo<LiveTableStatusDto | null>(() => {
    if (!selectedTableCode) return null;
    return liveTables.find((t) => t.tableCode === selectedTableCode) ?? null;
  }, [liveTables, selectedTableCode]);

  useEffect(() => {
    if (liveTablesQuery.isPending) return;
    const prevCount = prevReadyCountRef.current;
    if (
      prevCount !== null &&
      readyItemCount > prevCount &&
      soundEnabled
    ) {
      playReadyChime();
    }
    prevReadyCountRef.current = readyItemCount;
  }, [liveTablesQuery.isPending, readyItemCount, soundEnabled]);

  const serveReadyItemMutation = useMutation({
    mutationFn: ({ ticketId, itemId }: { ticketId: string; itemId: string }) =>
      updateKitchenItemStatus(ticketId, itemId, "SERVED"),
    onSuccess: async (updatedTicket, variables) => {
      const updateMatchingTicket = (tickets?: WaiterKitchenTicket[]) =>
        tickets?.map((currentTicket) => {
          const sameTicket =
            currentTicket.id === variables.ticketId ||
            currentTicket.id === updatedTicket.id ||
            Boolean(
              updatedTicket.orderId &&
                currentTicket.orderId === updatedTicket.orderId,
            ) ||
            currentTicket.orderNumber === updatedTicket.orderNumber;
          if (!sameTicket) return currentTicket;

          return {
            ...currentTicket,
            kitchenStatus: updatedTicket.kitchenStatus,
            kitchenUpdatedAt: updatedTicket.kitchenUpdatedAt,
            items: currentTicket.items.map((item) => {
              const savedItem = updatedTicket.items.find(
                (candidate) => candidate.id === item.id,
              );
              if (item.id !== variables.itemId) {
                return savedItem ? { ...item, ...savedItem } : item;
              }
              return {
                ...item,
                ...savedItem,
                kitchenStatus: savedItem?.kitchenStatus ?? "SERVED",
              };
            }),
          };
        });
      queryClient.setQueriesData<WaiterKitchenTicket[]>(
        { queryKey: WAITER_KITCHEN_TICKETS_KEY },
        updateMatchingTicket,
      );
      queryClient.setQueriesData<WaiterKitchenTicket[]>(
        { queryKey: WAITER_READY_TICKETS_KEY },
        (tickets) =>
          updateMatchingTicket(tickets)?.filter(
            (currentTicket) => getReadyKitchenItems(currentTicket).length > 0,
          ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY }),
        queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY }),
      ]);
      setToastMessage({
        kind: "success",
        text: "Ready item marked Served.",
      });
    },
    onError: (err) => {
      setToastMessage({
        kind: "error",
        text: extractWaiterApiErrorMessage(
          err,
          "Unable to mark item as served.",
        ),
      });
    },
  });

  const handleToggleMenuKOT = () => {
    if (activeMainView === "menu") {
      setActiveMainView("floor");
      return;
    }
    const target =
      selectedTable ??
      liveTables.find((t) => t.floorState === "FREE") ??
      liveTables[0] ??
      null;
    if (!target) {
      setToastMessage({
        kind: "error",
        text: "No floor tables available yet. Refresh to sync tables.",
      });
      return;
    }
    setMenuTargetTableCode(target.tableCode);
    setSelectedTableCode(null);
    setActiveMainView("menu");
  };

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
      className="min-h-dvh w-full max-w-full overflow-x-hidden bg-[#FAF3E6] dark:bg-[#1B1511] text-[#2B1F17] dark:text-[#F5EEE0] flex flex-col pb-20 md:pb-6"
    >
      {/* 1. COMPACT TOP HEADER BAR */}
      <header className="sticky top-0 z-30 w-full bg-[#FFFDF9]/95 dark:bg-[#251D17]/95 backdrop-blur-md border-b border-[#E6DEC8] dark:border-[#43352A]">
        <div className="max-w-7xl mx-auto px-3 sm:px-[24px] lg:px-[32px] h-[56px] sm:h-[64px] flex items-center justify-between gap-2 min-w-0">
          {/* Brand Identity */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-[36px] h-[36px] sm:w-[40px] sm:h-[40px] rounded-xl bg-[#8A5634] text-[#FFFDF9] flex items-center justify-center shrink-0 shadow-xs">
              <Utensils size={18} className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="block text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-[#8A5634] leading-none truncate">
                URQR SERVICE · {hotelName}
                {user?.name ? ` · ${user.name}` : ""}
              </span>
              <h1 className="text-sm sm:text-lg font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] tracking-tight truncate leading-tight mt-0.5">
                Waiter Floor
              </h1>
            </div>
          </div>

          {/* Right Controls: Online Pill, Menu / KOT Toggle, Chime, Refresh, Logout */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold ${
                !isOnline
                  ? "bg-[#FDF1F0] border-[#F2C9C6] text-[#C53939]"
                  : isRealtimeConnected
                    ? "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]"
                    : "bg-[#FAF3E6] border-[#E6DEC8] text-[#78695B]"
              }`}
            >
              {!isOnline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Offline</span>
                </>
              ) : (
                <>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isRealtimeConnected
                        ? "bg-[#2A7B46] animate-pulse"
                        : "bg-[#D9821E]"
                    }`}
                  />
                  <span>{isRealtimeConnected ? "Online" : "Sync"}</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleToggleMenuKOT}
              aria-label="Open Menu and KOT order picker"
              className={`px-3 py-1.5 sm:py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                activeMainView === "menu"
                  ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                  : "bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border-[#E6DEC8] dark:border-[#43352A]"
              }`}
            >
              <BookOpen size={14} className="w-[14px] h-[14px] shrink-0 text-[#8A5634]" aria-hidden="true" />
              <span>Menu / KOT</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? "Mute ready chime" : "Enable ready chime"}
              aria-pressed={soundEnabled}
              title={soundEnabled ? "Toggle Chime (On)" : "Toggle Chime (Muted)"}
              className="p-[8px] rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition cursor-pointer"
            >
              {soundEnabled ? (
                <Volume2 size={16} className="w-[16px] h-[16px] text-[#8A5634]" aria-hidden="true" />
              ) : (
                <VolumeX size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={invalidateWaiterQueries}
              aria-label="Refresh floor tables"
              title="Refresh Live Tables"
              className="p-[8px] rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition cursor-pointer"
            >
              <RefreshCw
                size={16}
                className={`w-[16px] h-[16px] ${
                  liveTablesQuery.isFetching ? "animate-spin text-[#8A5634]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Logout"
              title="Logout"
              className="p-[8px] sm:px-3 sm:py-2 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#FDF1F0] text-[#C53939] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <LogOut size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              <span className="hidden md:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-[24px] lg:px-[32px] pt-[16px] sm:pt-[20px] pb-[calc(84px+env(safe-area-inset-bottom))] md:pb-[24px] space-y-[14px] sm:space-y-[16px] min-w-0">
        {toastMessage && (
          <div
            role="status"
            className={`rounded-2xl border px-[16px] py-2.5 text-xs font-semibold flex items-center justify-between gap-2 shadow-xs ${
              toastMessage.kind === "success"
                ? "bg-[#EEF7F0] border-[#CBE3D1] text-[#2A7B46]"
                : "bg-[#FDF1F0] border-[#F2C9C6] text-[#8E2424]"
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

        {activeMainView === "menu" ? (
          <WaiterMenuView
            tables={liveTables}
            initialTableCode={menuTargetTableCode}
            onBackToFloor={() => setActiveMainView("floor")}
            onOrderSuccess={(msg) =>
              setToastMessage({ kind: "success", text: msg })
            }
            onOrderError={(msg) =>
              setToastMessage({ kind: "error", text: msg })
            }
          />
        ) : (
          <>
            {/* Page Heading Row + Right-Aligned Tab Bar (Fixed Bottom Bar on Mobile) + Clock */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-2xl font-bold text-[#2B1F17] dark:text-[#F5EEE0] tracking-tight truncate">
                    Live tables &amp; pickup
                  </h2>
                  <p className="text-xs sm:text-sm text-[#78695B] dark:text-[#BFAEA0] mt-0.5 truncate">
                    Synced with Kitchen, Customer QR &amp; Cashier POS.
                  </p>
                </div>

                {/* Compact Clock Badge visible on Smartphones */}
                <div className="inline-flex md:hidden items-center gap-1 text-[11px] text-[#78695B] bg-[#FFFDF9] dark:bg-[#251D17] px-2.5 py-1.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] shrink-0">
                  <Clock className="w-3 h-3 text-[#8A5634]" aria-hidden="true" />
                  <span className="font-mono font-bold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                    {formatShiftClock(nowMs)}
                  </span>
                </div>
              </div>

              {/* Single Responsive Tab Bar: Bottom Bar (<768px) | Inline Right Pill Rail (>=768px) */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div
                  role="tablist"
                  aria-label="Waiter workspace views"
                  className="fixed bottom-0 inset-x-2 z-30 grid grid-cols-3 items-center gap-1 rounded-t-2xl border border-b-0 border-[#E6DEC8] bg-[#FFFDF9]/95 px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(43,31,23,0.08)] backdrop-blur-md dark:border-[#43352A] dark:bg-[#251D17]/95 md:static md:z-auto md:inset-auto md:inline-flex md:items-center md:gap-1 md:rounded-2xl md:border-b md:p-1 md:shadow-none"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="waiter-tab-tables"
                    aria-label={`Tables (${liveTables.length})`}
                    aria-selected={activeTab === "tables"}
                    onClick={() => setActiveTab("tables")}
                    className={`flex min-h-[44px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[10px] leading-none transition md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-2 md:text-sm md:leading-normal ${
                      activeTab === "tables"
                        ? "font-bold bg-[#F5ECE4] text-[#8A5634] md:bg-[#8A5634] md:text-[#FFFDF9]"
                        : "font-semibold text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17]"
                    }`}
                  >
                    <LayoutGrid size={16} className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                    <span className="md:hidden">Tables ({liveTables.length})</span>
                    <span className="hidden md:inline">
                      Live Tables (<span className="font-mono tabular-nums">{liveTables.length}</span>)
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    data-testid="waiter-tab-ready"
                    aria-label={`Ready to Serve (${readyItemCount})`}
                    aria-selected={activeTab === "ready"}
                    onClick={() => setActiveTab("ready")}
                    className={`flex min-h-[44px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[10px] leading-none transition md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-2 md:text-sm md:leading-normal ${
                      activeTab === "ready"
                        ? "font-bold bg-[#EEF7F0] text-[#2A7B46] md:bg-[#8A5634] md:text-[#FFFDF9]"
                        : "font-semibold text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17]"
                    }`}
                  >
                    <ChefHat size={16} className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                    <span className="md:hidden">Ready</span>
                    <span className="hidden md:inline-flex md:items-center md:gap-1.5">
                      <span>Ready to Serve</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold font-mono tabular-nums ${
                          activeTab === "ready"
                            ? "bg-[#2A7B46] text-[#FFFDF9] md:bg-[#2A7B46]"
                            : readyItemCount > 0
                              ? "bg-[#2A7B46] text-[#FFFDF9]"
                              : "bg-[#FAF3E6] text-[#78695B] border border-[#E6DEC8]"
                        }`}
                      >
                        {readyItemCount}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    data-testid="waiter-tab-calls"
                    aria-label={`Customer Calls (${customerCalls.length})`}
                    aria-selected={activeTab === "calls"}
                    onClick={() => setActiveTab("calls")}
                    className={`flex min-h-[44px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[10px] leading-none transition md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-2 md:text-sm md:leading-normal ${
                      activeTab === "calls"
                        ? "font-bold bg-[#FDF1F0] text-[#C53939] md:bg-[#8A5634] md:text-[#FFFDF9]"
                        : "font-semibold text-[#78695B] dark:text-[#E6D8C8] hover:text-[#2B1F17]"
                    }`}
                  >
                    <span className="relative md:hidden">
                      <BellRing size={16} className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                      {customerCalls.length > 0 && (
                        <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C53939] px-1 text-[10px] font-extrabold leading-none text-[#FFFDF9]">
                          {customerCalls.length}
                        </span>
                      )}
                    </span>
                    <span className="md:hidden">Calls</span>
                    <span className="hidden md:inline-flex md:items-center md:gap-1.5">
                      <BellRing size={16} className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                      <span>Customer Calls</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold font-mono tabular-nums ${
                          activeTab === "calls"
                            ? "bg-[#C53939] text-[#FFFDF9]"
                            : customerCalls.length > 0
                              ? "bg-[#C53939] text-[#FFFDF9]"
                              : "bg-[#FAF3E6] text-[#78695B] border border-[#E6DEC8]"
                        }`}
                      >
                        {customerCalls.length}
                      </span>
                    </span>
                  </button>
                </div>

                {/* Desktop & Tablet Clock Pill */}
                <div className="hidden md:inline-flex items-center gap-1.5 text-xs text-[#78695B] bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 py-2.5 rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] shrink-0">
                  <Clock className="w-3.5 h-3.5 text-[#8A5634]" aria-hidden="true" />
                  <span className="font-mono font-semibold text-[#2B1F17] dark:text-[#F5EEE0] tabular-nums">
                    {formatShiftClock(nowMs)}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Centrifugo Sync Ticker Bar */}
            <div className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl px-3 sm:px-[16px] py-2 sm:py-2.5 border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded-md bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-bold uppercase tracking-wider text-[#8A5634] shrink-0">
                  Live Sync
                </span>
                <p
                  data-testid="waiter-live-sync-ticker"
                  className="text-[#78695B] dark:text-[#BFAEA0] truncate font-medium text-[11px] sm:text-xs"
                >
                  {lastSyncEvent
                    ? `[${lastSyncEvent.timestamp}] ${lastSyncEvent.summary} on ${lastSyncEvent.channel}`
                    : `Connected to hotel:${tenantId ?? "hotel"}:orders, kitchen, catalog • Waiting for live events...`}
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#9E8E7E] hidden sm:inline shrink-0">
                RBAC: Waiter
              </span>
            </div>

            {activeTab === "tables" ? (
              <div className="space-y-[14px] sm:space-y-[16px]">
                {/* Filter Rail + Search + Ready Quick Pill */}
                <section className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-2.5 sm:p-[16px] border border-[#E6DEC8] dark:border-[#43352A] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
                  <div
                    role="group"
                    aria-label="Filter tables by floor status"
                    className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
                  >
                    {FLOOR_FILTER_TABS.map((tab) => {
                      const isActive = filterTab === tab.key;
                      const displayLabel =
                        tab.key === "READY" ? "Ready to Serve" : tab.label;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setFilterTab(tab.key)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                            isActive
                              ? "bg-[#8A5634] text-[#FFFDF9]"
                              : "bg-[#FAF3E6] dark:bg-[#2E241C] text-[#78695B] dark:text-[#E6D8C8] hover:bg-[#F5ECE4] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A]"
                          }`}
                        >
                          {displayLabel} ({countsByFilter[tab.key]})
                        </button>
                      );
                    })}
                  </div>

                  <div className="w-full lg:w-[240px] shrink-0">
                    <div className="relative w-full">
                      <Search
                        size={14}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-[14px] h-[14px] text-[#78695B]"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Table or order #..."
                        aria-label="Search tables by code or order number"
                        className="w-full py-2 pl-[34px] pr-7 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#1F1813] text-xs text-[#2B1F17] dark:text-[#F5EEE0] placeholder:text-[#78695B] focus:bg-[#FFFDF9] focus:border-[#8A5634] focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Clear table search"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#78695B] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {/* Full-Width Responsive Architectural Table Grid (2-5 Columns) */}
                <section aria-label="Floor tables">
                  {liveTablesQuery.isPending ? (
                    <div
                      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 animate-pulse"
                      role="status"
                      aria-busy="true"
                    >
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <div
                          key={idx}
                          className="h-36 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
                        />
                      ))}
                    </div>
                  ) : liveTablesQuery.isError ? (
                    <div className="rounded-2xl border border-[#F2C9C6] bg-[#FFFDF9] p-6 text-center flex flex-col items-center gap-3">
                      <p className="text-sm font-semibold text-[#C53939]">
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
                    <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:bg-[#251D17] p-10 text-center space-y-1.5">
                      <p className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                        No tables match this filter
                      </p>
                      <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                        Switch to &ldquo;All&rdquo; or clear your search above.
                      </p>
                    </div>
                  ) : (
                    <div
                      data-testid="waiter-tables-grid"
                      className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 items-stretch"
                    >
                      {filteredTables.map((table) => {
                        const stateMeta = FLOOR_STATE_META[table.floorState];
                        const isSelected = selectedTableCode === table.tableCode;
                        const isFree = table.floorState === "FREE";
                        const activeCall = callsByTableCode.get(table.tableCode);
                        const { chairs, occupiedChairs } = resolveTableChairConfig(
                          table.tableCode,
                          table.floorState,
                          chairMap,
                        );
                        const topChairCount = Math.ceil(chairs / 2);
                        const bottomChairCount = Math.floor(chairs / 2);

                        return (
                          <button
                            key={table.tableId}
                            type="button"
                            data-testid={`waiter-table-card-${table.tableCode}`}
                            aria-pressed={isSelected}
                            onClick={() => setSelectedTableCode(table.tableCode)}
                            className={`group relative overflow-hidden cursor-pointer bg-[#FFFDF9] dark:bg-[#251D17] rounded-xl sm:rounded-2xl border shadow-xs hover:shadow-md active:scale-[0.99] transition-all text-left flex flex-col justify-between min-w-0 ${
                              activeCall
                                ? "border-[#C53939]"
                                : stateMeta.cardAccentClass
                            } ${
                              isSelected
                                ? "ring-2 ring-[#8A5634] ring-offset-2 ring-offset-[#FAF3E6]"
                                : ""
                            }`}
                          >
                            {/* Left Status Accent Stripe */}
                            <span
                              aria-hidden="true"
                              className={`absolute inset-y-0 left-0 w-1 ${
                                activeCall ? "bg-[#C53939]" : stateMeta.stripeClass
                              }`}
                            />

                            {/* Top Strip: Zone, Source & Compact Status Pill */}
                            <div className="pl-3 pr-2.5 pt-2.5 pb-1 flex items-center justify-between gap-1.5 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-[10px] font-bold text-[#78695B] dark:text-[#BFAEA0] truncate">
                                  {table.tableLabel}
                                </span>
                                {table.orderSource === "QR_CUSTOMER" && (
                                  <span className="px-1 py-0.5 rounded bg-[#FAF3E6] border border-[#E6DEC8] text-[8px] font-extrabold text-[#8A5634] shrink-0 leading-none">
                                    QR
                                  </span>
                                )}
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold border shrink-0 leading-none ${stateMeta.badgeClass}`}
                              >
                                {stateMeta.label}
                              </span>
                            </div>

                            {/* Centerpiece: Compact Visual Tabletop & Dynamic Chair Seat Pips */}
                            <div className="pl-3 pr-2.5 py-1.5 flex flex-col items-center justify-center gap-1 min-w-0">
                              <div className="w-3/4 flex items-center justify-center gap-1">
                                {Array.from({ length: topChairCount }, (_, idx) => (
                                  <span
                                    key={idx}
                                    className={`h-1.5 flex-1 max-w-[20px] rounded-full transition ${
                                      (chairMap[table.tableCode]?.occupiedChairIndexes ??
                                        Array.from({ length: occupiedChairs }, (_, index) => index)).includes(idx)
                                        ? "bg-[#8A5634] dark:bg-[#B07C54]"
                                        : "bg-[#E6DEC8] dark:bg-[#43352A]"
                                    }`}
                                  />
                                ))}
                              </div>

                              <div
                                className={`w-full py-2 px-2.5 rounded-lg sm:rounded-xl border flex items-center justify-between gap-1.5 transition min-w-0 ${stateMeta.tabletopClass}`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span className="text-sm font-extrabold tracking-tight truncate">
                                      {table.tableCode}
                                    </span>
                                    {table.orderNumber && (
                                      <span className="text-[9px] font-mono font-bold px-1 py-0.5 rounded bg-[#FFFDF9]/80 dark:bg-[#1B1511]/70 text-[#78695B] dark:text-[#E6D8C8] truncate">
                                        {table.orderNumber}
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    data-testid={`waiter-table-seats-${table.tableCode}`}
                                    className="text-[10px] opacity-85 leading-tight mt-0.5 truncate font-mono tabular-nums"
                                  >
                                    {occupiedChairs}/{chairs} seats
                                  </p>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {activeCall && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#C53939] text-[#FFFDF9] text-[8px] font-extrabold uppercase tracking-wider">
                                      CALL
                                    </span>
                                  )}
                                  <ChevronRight
                                    size={14}
                                    className="w-[14px] h-[14px] opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0"
                                    aria-hidden="true"
                                  />
                                </div>
                              </div>

                              <div className="w-3/4 flex items-center justify-center gap-1">
                                {Array.from({ length: bottomChairCount }, (_, idx) => {
                                  const seatIndex = topChairCount + idx;
                                  return (
                                    <span
                                      key={idx}
                                      className={`h-1.5 flex-1 max-w-[20px] rounded-full transition ${
                                    (chairMap[table.tableCode]?.occupiedChairIndexes ??
                                      Array.from({ length: occupiedChairs }, (_, index) => index)).includes(seatIndex)
                                          ? "bg-[#8A5634] dark:bg-[#B07C54]"
                                          : "bg-[#E6DEC8] dark:bg-[#43352A]"
                                      }`}
                                    />
                                  );
                                })}
                              </div>
                            </div>

                            {/* Bottom Strip: Compact Progress Tag & Payable Total */}
                            <div className="pl-3 pr-2.5 py-1.5 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-t border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-1.5 text-[11px] min-w-0">
                              <div className="min-w-0">
                                {isFree ? (
                                  <span className="text-[10px] text-[#9E8E7E] truncate block">
                                    {occupiedChairs > 0 ? "Seated" : "Tap to seat"}
                                  </span>
                                ) : (
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-bold text-[9px] leading-none inline-block ${
                                      table.floorState === "READY"
                                        ? "bg-[#EEF7F0] text-[#2A7B46]"
                                        : table.floorState === "BILL_DUE"
                                          ? "bg-[#FFFDF9] text-[#78695B] border border-[#E6DEC8]"
                                          : "bg-[#FEF6E7] text-[#B56E18]"
                                    }`}
                                  >
                                    {table.floorState === "READY"
                                      ? "Ready"
                                      : table.floorState === "BILL_DUE"
                                        ? "Bill Due"
                                        : "Cooking"}
                                  </span>
                                )}
                              </div>

                              <span className="font-mono font-extrabold text-xs text-[#2B1F17] dark:text-[#F5EEE0] shrink-0 tabular-nums">
                                {isFree ? "—" : formatInr(table.grandTotal)}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            ) : activeTab === "ready" ? (
              /* SUB-TAB 2: READY TO SERVE PICKUP QUEUE (Matches Screenshot 5) */
              <section
                aria-label="Ready to serve kitchen tickets"
                className="space-y-[16px] min-w-0"
              >
                {/* Header Banner */}
                <div className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-[16px] border border-[#E6DEC8] dark:border-[#43352A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                      Kitchen Pickup Queue (READY &rarr; SERVED)
                    </h3>
                    <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] mt-0.5">
                      Serve each ready item separately. The other items in an order stay in their current kitchen state.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#2A7B46] bg-[#EEF7F0] border border-[#CBE3D1] px-3 py-1.5 rounded-xl self-start sm:self-center shrink-0">
                    RBAC: READY &rarr; SERVED Permitted
                  </span>
                </div>

                {readyTicketsQuery.isPending && readyTickets.length === 0 ? (
                  <div
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[16px] animate-pulse"
                    role="status"
                  >
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="h-44 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9]"
                      />
                    ))}
                  </div>
                ) : readyTickets.length === 0 ? (
                  <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:bg-[#251D17] p-10 text-center space-y-2">
                    <div className="w-10 h-10 rounded-full bg-[#FAF3E6] border border-[#E6DEC8] flex items-center justify-center mx-auto text-[#8A5634]">
                      <ChefHat size={20} className="w-[20px] h-[20px]" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                      No dishes waiting at the pass
                    </p>
                    <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                      Items marked READY by the kitchen appear here automatically with an individual Serve action.
                    </p>
                  </div>
                ) : (
                  <div className="grid auto-rows-fr grid-cols-1 items-stretch gap-[16px] sm:grid-cols-2 lg:grid-cols-3">
                    {readyTickets.map((ticket) => {
                      const tableBadge =
                        ticket.tableCode ?? ticket.tableNumber ?? "Counter";
                      const sourceMeta = getOrderSourceMeta(
                        ticket.orderSource ?? null,
                      );
                      const timer = evaluateKitchenTimer(
                        ticket.createdAt,
                        nowMs,
                      );
                      const readyItems = [...getReadyKitchenItems(ticket)].sort(
                        (left, right) => {
                          const leftTime = Date.parse(
                            left.kitchenUpdatedAt ??
                              ticket.kitchenUpdatedAt ??
                              ticket.createdAt,
                          );
                          const rightTime = Date.parse(
                            right.kitchenUpdatedAt ??
                              ticket.kitchenUpdatedAt ??
                              ticket.createdAt,
                          );
                          return rightTime - leftTime;
                        },
                      );

                      return (
                        <article
                          key={ticket.id}
                          data-testid={`waiter-ready-card-${ticket.id}`}
                          className="flex h-[320px] w-full min-w-0 flex-col gap-3.5 overflow-hidden rounded-2xl border-2 border-[#2A7B46] bg-[#FFFDF9] p-[16px] shadow-xs dark:bg-[#251D17]"
                        >
                          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
                            <header className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="px-2.5 py-0.5 rounded-lg bg-[#2A7B46] text-[#FFFDF9] text-xs font-extrabold">
                                    {tableBadge}
                                  </span>
                                  {ticket.tableLabel && (
                                    <span className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0] truncate">
                                      {ticket.tableLabel}
                                    </span>
                                  )}
                                  <span className="text-[11px] font-mono text-[#78695B]">
                                    • #{ticket.orderNumber}
                                  </span>
                                  {sourceMeta && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${sourceMeta.badgeClass}`}
                                    >
                                      {sourceMeta.label}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2 py-1 rounded-full text-[10px] font-mono font-semibold bg-[#FAF3E6] text-[#78695B] border border-[#E6DEC8] tabular-nums">
                                  {timer.formatted}
                                </span>
                                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1]">
                                  READY
                                </span>
                              </div>
                            </header>

                            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
                              {readyItems.map((item, idx) => {
                                const isServingItem =
                                  serveReadyItemMutation.isPending &&
                                  serveReadyItemMutation.variables?.ticketId ===
                                    ticket.id &&
                                  serveReadyItemMutation.variables?.itemId ===
                                    item.id;
                                return (
                                <li
                                  key={item.id ?? `${ticket.id}-${idx}`}
                                  className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF3E6] p-3 text-sm font-extrabold text-[#2B1F17] dark:bg-[#2E241C] dark:text-[#F5EEE0]"
                                >
                                  <div className="min-w-0 flex-1">
                                  {item.quantity}× {item.name}
                                  {item.notes && (
                                    <p className="text-xs text-[#8A5634] font-medium">
                                      Note: {item.notes}
                                    </p>
                                  )}
                                  </div>
                                  {item.id ? (
                                    <button
                                      type="button"
                                      data-testid={`waiter-ready-serve-item-${item.id}`}
                                      aria-label={`Serve ${item.name}`}
                                      title={`Serve ${item.name}`}
                                      disabled={serveReadyItemMutation.isPending}
                                      onClick={() =>
                                        serveReadyItemMutation.mutate({
                                          ticketId: ticket.id,
                                          itemId: item.id!,
                                        })
                                      }
                                      className="shrink-0 rounded-lg bg-[#2A7B46] px-3 py-2 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                      {isServingItem ? "Serving..." : "Serve"}
                                    </button>
                                  ) : (
                                    <span className="shrink-0 text-[10px] font-semibold text-[#78695B]">
                                      No item reference
                                    </span>
                                  )}
                                </li>
                                );
                              })}
                            </ul>

                            {ticket.notes && (
                              <p className="line-clamp-2 shrink-0 text-xs font-medium text-[#8A5634]">
                                Note: {ticket.notes}
                              </p>
                            )}
                          </div>

                          <div className="mt-auto flex shrink-0 items-center gap-2 pt-1">
                            {ticket.tableCode && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTableCode(
                                    ticket.tableCode ?? null,
                                  );
                                  setActiveTab("tables");
                                }}
                                className="py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Table</span>
                              </button>
                            )}

                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : (
              /* SUB-TAB 3: CUSTOMER ASSISTANCE CALLS */
              <section
                aria-label="Customer assistance calls"
                data-testid="waiter-calls-section"
                className="space-y-[16px] min-w-0"
              >
                <div className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-[16px] border border-[#E6DEC8] dark:border-[#43352A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                      Customer Assistance Calls
                    </h3>
                    <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] mt-0.5">
                      Guests requesting waiter attention at their table. Tap{" "}
                      <strong>Attend Call</strong> once resolved or{" "}
                      <strong>Open Table</strong> to inspect orders.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#C53939] bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-1.5 rounded-xl self-start sm:self-center shrink-0">
                    Live Table Bell Queue
                  </span>
                </div>

                {customerCallsQuery.isError ? (
                  <div role="alert" className="rounded-2xl border border-[#F2C9C6] bg-[#FDF1F0] p-6 text-center text-sm text-[#9B1C1C]">
                    Customer calls could not be loaded. {extractWaiterApiErrorMessage(customerCallsQuery.error)}
                    <button
                      type="button"
                      onClick={() => void customerCallsQuery.refetch()}
                      className="ml-2 font-bold underline"
                    >
                      Retry
                    </button>
                  </div>
                ) : customerCalls.length === 0 ? (
                  <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:bg-[#251D17] p-10 text-center space-y-2">
                    <div className="w-[40px] h-[40px] rounded-full bg-[#FDF1F0] border border-[#F2C9C6] flex items-center justify-center mx-auto text-[#C53939]">
                      <BellRing size={20} className="w-[20px] h-[20px]" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                      No active customer calls
                    </p>
                    <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                      Table bell requests triggered from QR ordering will appear here in real time.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[16px] items-stretch">
                    {customerCalls.map((call) => {
                      const matchedTable = liveTables.find(
                        (t) => t.tableCode === call.tableCode,
                      );
                      const chairStats = resolveTableChairConfig(
                        call.tableCode,
                        matchedTable?.floorState ?? "FREE",
                        chairMap,
                      );

                      return (
                        <article
                          key={call.id}
                          data-testid={`waiter-call-card-${call.tableCode}`}
                          className="bg-[#FFFDF9] dark:bg-[#251D17] rounded-2xl p-[16px] border-2 border-[#C53939]/60 flex flex-col justify-between gap-3.5 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2.5 py-0.5 rounded-lg bg-[#C53939] text-[#FFFDF9] text-xs font-extrabold">
                                  {call.tableCode}
                                </span>
                                <span className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                                  {call.tableLabel}
                                </span>
                                <span className="text-[11px] font-mono text-[#78695B]">
                                  • {call.timestamp}
                                </span>
                              </div>
                              <p className="mt-2 text-sm font-bold text-[#C53939]">
                                {call.message}
                              </p>
                              <p className="mt-1 text-xs text-[#78695B] dark:text-[#BFAEA0]">
                                {chairStats.occupiedChairs}/{chairStats.chairs} seated
                                {matchedTable?.orderNumber
                                  ? ` • #${matchedTable.orderNumber} (${formatInr(matchedTable.grandTotal)})`
                                  : ""}
                              </p>
                            </div>
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#FDF1F0] text-[#C53939] border border-[#F2C9C6] shrink-0">
                              CALLING
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTableCode(call.tableCode);
                                setActiveTab("tables");
                              }}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#2B1F17] border border-[#E6DEC8] font-bold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Eye size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                              <span>Open Table</span>
                            </button>

                            <button
                              type="button"
                              disabled={attendCustomerCallMutation.isPending}
                              onClick={() => handleAttendCall(call.id)}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9] font-extrabold text-xs transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-wait disabled:opacity-60"
                            >
                              <Check size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                              <span>Attend Call</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {/* 3. SLIDE-OVER TABLE DRAWER */}
      <WaiterOrderSheet
        table={selectedTable}
        liveTables={liveTables}
        chairs={
          selectedTable
            ? resolveTableChairConfig(
                selectedTable.tableCode,
                selectedTable.floorState,
                chairMap,
              ).chairs
            : 4
        }
        occupiedChairs={
          selectedTable
            ? resolveTableChairConfig(
                selectedTable.tableCode,
                selectedTable.floorState,
                chairMap,
              ).occupiedChairs
            : 0
        }
        occupiedChairIndexes={
          selectedTable
            ? resolveTableChairConfig(
                selectedTable.tableCode,
                selectedTable.floorState,
                chairMap,
              ).occupiedChairIndexes
            : []
        }
        activeCall={
          selectedTable ? (callsByTableCode.get(selectedTable.tableCode) ?? null) : null
        }
        onClose={() => setSelectedTableCode(null)}
        onOpenFullMenu={(code) => {
          setSelectedTableCode(null);
          setMenuTargetTableCode(code);
          setActiveMainView("menu");
        }}
        onAdjustChairs={handleAdjustChairs}
        onToggleChairSeat={handleToggleChairSeat}
        onVacateTable={handleVacateTable}
        onAttendCall={handleAttendCall}
        onOrderSuccess={(msg) =>
          setToastMessage({ kind: "success", text: msg })
        }
      />
    </div>
  );
}

export default WaiterFloorPage;

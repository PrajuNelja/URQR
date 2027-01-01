import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "../../../lib/authStore";
import {
  useCentrifugoStore,
  type OrderCreatedEvent,
} from "../../../lib/centrifugo/centrifugoStore";
import { updateKitchenItemStatus } from "../../Kitchen/kitchenApi";
import { useKitchenRealtime } from "../../Kitchen/Hooks/useKitchenRealtime";
import { getOrders } from "../../Table_Management/Components/Dashboard/ordersApi";
import type { OrderView } from "../../Table_Management/Types/Orders";
import { useCentrifugo } from "../../Table_Management/Hooks/useCentrifugo";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
import {
  getWaiterFloorChairSearchText,
  matchesFloorFilter,
} from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  attendCustomerCall,
  extractWaiterApiErrorMessage,
  fetchCustomerCalls,
  fetchKitchenTickets,
  fetchLiveTables,
  fetchReadyKitchenTickets,
  fetchWaiterMenuItems,
  getReadyKitchenItems,
} from "../Services/WaiterTabletApi";
import {
  readWaiterOfflineCache,
  writeWaiterOfflineCache,
} from "../Services/WaiterOfflineCache";
import type {
  CustomerCallItem,
  FloorFilterTab,
  LiveTableStatusDto,
  WaiterChairCancellationNotice,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

const DISMISSED_CANCELS_STORAGE_PREFIX = "urqr_waiter_dismissed_cancels";
const CANCEL_LOOKBACK_MS = 12 * 60 * 60 * 1000;

function readDismissedCancelIds(tenantId: string | null): Set<string> {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return new Set();
    }
    const raw = window.localStorage.getItem(
      `${DISMISSED_CANCELS_STORAGE_PREFIX}:${tenantId ?? "anon"}`,
    );
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeDismissedCancelIds(tenantId: string | null, ids: Set<string>): void {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return;
    }
    window.localStorage.setItem(
      `${DISMISSED_CANCELS_STORAGE_PREFIX}:${tenantId ?? "anon"}`,
      JSON.stringify(Array.from(ids).slice(-100)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export interface UseWaiterTabletFloorDataParams {
  enableRealtime: boolean;
  accessToken: string | null;
  tenantId: string | null;
  filterTab: FloorFilterTab;
  searchQuery: string;
  onToast: (toast: { kind: "success" | "error"; text: string }) => void;
}

export function useWaiterTabletFloorData({
  enableRealtime,
  accessToken,
  tenantId,
  filterTab,
  searchQuery,
  onToast,
}: UseWaiterTabletFloorDataParams) {
  const queryClient = useQueryClient();
  const centrifugoStatus = useCentrifugoStore((state) => state.status);
  const userRole = useAuthStore((state) => state.user?.role);
  const normalizedRole = userRole?.trim().toUpperCase();
  const isWaiterRole =
    normalizedRole === "WAITER" || normalizedRole === "ROLE_WAITER";

  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveTablesRef = useRef<LiveTableStatusDto[]>([]);
  const [dismissedCancelIds, setDismissedCancelIds] = useState<Set<string>>(() =>
    readDismissedCancelIds(tenantId),
  );
  const dismissedCancelIdsRef = useRef(dismissedCancelIds);
  useEffect(() => {
    dismissedCancelIdsRef.current = dismissedCancelIds;
  }, [dismissedCancelIds]);
  const [realtimeCancels, setRealtimeCancels] = useState<
    WaiterChairCancellationNotice[]
  >([]);
  const [unvacatedRealtimeCancels, setUnvacatedRealtimeCancels] = useState<
    Array<{ orderId: string; chairCode: string }>
  >([]);
  const [vacatedCancelledOrderIds, setVacatedCancelledOrderIds] = useState<
    Set<string>
  >(() => new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const flushWaiterInvalidation = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
    void queryClient.invalidateQueries({
      queryKey: ["waiter", "cancelled-orders"],
    });
  }, [queryClient]);

  const invalidateWaiterQueries = useCallback(() => {
    if (invalidateTimerRef.current !== null) return;
    invalidateTimerRef.current = setTimeout(() => {
      invalidateTimerRef.current = null;
      flushWaiterInvalidation();
    }, 50);
  }, [flushWaiterInvalidation]);

  useEffect(() => {
    return () => {
      if (invalidateTimerRef.current !== null) {
        clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
    };
  }, []);

  const isOnline = useNetworkStatus();
  const realtimeEnabled = Boolean(enableRealtime && accessToken && tenantId && isOnline);
  const isRealtimeConnected = isOnline && centrifugoStatus === "connected";

  const handleRealtimeOrder = useCallback(
    (event: OrderCreatedEvent) => {
      if (
        event.eventType?.toLowerCase() === "order.status_changed" &&
        event.status?.toUpperCase() === "CANCELLED" &&
        !dismissedCancelIdsRef.current.has(event.orderId)
      ) {
        const matchedTable = liveTablesRef.current.find(
          (t) =>
            (event.chairCode &&
              t.tableCode.toUpperCase() === event.chairCode.toUpperCase()) ||
            t.orderId === event.orderId,
        );
        const resolvedChairCode =
          event.chairCode?.trim() ||
          (typeof event.tableNumber === "string"
            ? event.tableNumber.trim()
            : undefined) ||
          matchedTable?.tableCode;
        if (resolvedChairCode) {
          const notice: WaiterChairCancellationNotice = {
            orderId: event.orderId,
            orderNumber:
              event.orderNumber || matchedTable?.orderNumber || event.orderId,
            chairCode: resolvedChairCode,
            reason: event.reason ?? null,
            cancelledAmount:
              event.totalAmount > 0
                ? event.totalAmount
                : matchedTable?.grandTotal ?? 0,
            cancelledAt: event.createdAt ?? new Date().toISOString(),
          };
          setRealtimeCancels((prev) => [
            notice,
            ...prev.filter((entry) => entry.orderId !== notice.orderId),
          ]);
          const normalizedChairKey = resolvedChairCode.trim().toUpperCase();
          if (normalizedChairKey) {
            setUnvacatedRealtimeCancels((prev) => [
              { orderId: notice.orderId, chairCode: normalizedChairKey },
              ...prev.filter((entry) => entry.orderId !== notice.orderId),
            ]);
          }
        }
      }
      invalidateWaiterQueries();
    },
    [invalidateWaiterQueries],
  );

  useCentrifugo({
    enabled: realtimeEnabled,
    onOrder: handleRealtimeOrder,
    onOrderStatusChanged: handleRealtimeOrder,
  });

  useKitchenRealtime({
    enabled: realtimeEnabled && !isWaiterRole,
    onKitchenEvent: invalidateWaiterQueries,
    onOrderCancelled: invalidateWaiterQueries,
    onReconnect: invalidateWaiterQueries,
  });

  useEffect(() => {
    if (import.meta.env.MODE === "test" || !accessToken || !tenantId || !isOnline) {
      return;
    }
    void queryClient.prefetchQuery({
      queryKey: WAITER_MENU_ITEMS_KEY,
      staleTime: 60_000,
      queryFn: async ({ signal }) => {
        const items = await fetchWaiterMenuItems(signal);
        writeWaiterOfflineCache(tenantId, { menuItems: items });
        return items;
      },
    });
    void queryClient.prefetchQuery({
      queryKey: [...WAITER_KITCHEN_TICKETS_KEY, "warm"],
      staleTime: 10_000,
      queryFn: async ({ signal }) => {
        const tickets = await fetchKitchenTickets(signal);
        writeWaiterOfflineCache(tenantId, { kitchenTickets: tickets });
        return tickets;
      },
    });
  }, [accessToken, tenantId, isOnline, queryClient]);

  const liveTablesQuery = useQuery({
    queryKey: [...WAITER_LIVE_TABLES_KEY, tenantId ?? "anon"],
    enabled: isOnline,
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      const tables = await fetchLiveTables(signal);
      writeWaiterOfflineCache(tenantId, { liveTables: tables });
      return tables;
    },
    placeholderData: (prev) => prev ?? readWaiterOfflineCache(tenantId).liveTables,
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: realtimeEnabled ? 2_000 : false,
  });

  const readyTicketsQuery = useQuery({
    queryKey: [...WAITER_READY_TICKETS_KEY, tenantId ?? "anon"],
    enabled: isOnline,
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      try {
        const tickets = await fetchReadyKitchenTickets(signal);
        writeWaiterOfflineCache(tenantId, { readyTickets: tickets });
        return tickets;
      } catch (err) {
        const msg = extractWaiterApiErrorMessage(err);
        if (msg.toLowerCase().includes("permission")) return [];
        throw err;
      }
    },
    placeholderData: (prev) => prev ?? readWaiterOfflineCache(tenantId).readyTickets,
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: realtimeEnabled ? 2_000 : false,
  });

  const customerCallsQuery = useQuery({
    queryKey: [...WAITER_CUSTOMER_CALLS_KEY, tenantId ?? "anon"],
    queryFn: async ({ signal }) => {
      const calls = await fetchCustomerCalls(signal);
      writeWaiterOfflineCache(tenantId, { customerCalls: calls });
      return calls;
    },
    enabled: Boolean(accessToken && tenantId && isOnline),
    networkMode: "offlineFirst",
    placeholderData: (prev) => prev ?? readWaiterOfflineCache(tenantId).customerCalls,
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: realtimeEnabled ? 2_500 : false,
  });

  const liveTables = useMemo(
    () =>
      [...(liveTablesQuery.data ?? [])].sort((left, right) =>
        left.tableCode.localeCompare(right.tableCode, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      ),
    [liveTablesQuery.data],
  );

  useEffect(() => {
    liveTablesRef.current = liveTables;
  }, [liveTables]);

  const cancelledOrdersQuery = useQuery({
    queryKey: ["waiter", "cancelled-orders", tenantId ?? "anon"],
    enabled: Boolean(accessToken && tenantId && isOnline),
    queryFn: async ({ signal }) => {
      try {
        const res = await getOrders(
          { status: "CANCELLED", page: 0, size: 40, sort: "updatedAt,desc" },
          signal,
        );
        return res.content.filter((ord) => ord.status === "CANCELLED");
      } catch {
        return [];
      }
    },
    staleTime: 2_000,
    refetchInterval: realtimeEnabled ? 5_000 : false,
  });

  const dismissChairCancellation = useCallback(
    (orderId: string) => {
      setDismissedCancelIds((prev) => {
        if (prev.has(orderId)) return prev;
        const next = new Set(prev);
        next.add(orderId);
        writeDismissedCancelIds(tenantId, next);
        return next;
      });
      setRealtimeCancels((prev) =>
        prev.filter((entry) => entry.orderId !== orderId),
      );
    },
    [tenantId],
  );

  const dismissChairCancellationsForChair = useCallback(
    (chairCode: string) => {
      const normalized = chairCode.trim().toUpperCase();
      if (!normalized) return;
      const nowIso = new Date().toISOString();
      const vacatedIds = new Set<string>();
      for (const entry of unvacatedRealtimeCancels) {
        if (entry.chairCode.trim().toUpperCase() === normalized) {
          vacatedIds.add(entry.orderId);
        }
      }
      for (const notice of realtimeCancels) {
        if (notice.chairCode.trim().toUpperCase() === normalized) {
          vacatedIds.add(notice.orderId);
        }
      }
      for (const ord of cancelledOrdersQuery.data ?? []) {
        const code = (ord.chairCode ?? ord.tableCode ?? "").trim().toUpperCase();
        if (code === normalized) {
          vacatedIds.add(ord.id);
        }
      }
      setUnvacatedRealtimeCancels((prev) =>
        prev.filter((entry) => entry.chairCode.trim().toUpperCase() !== normalized),
      );
      setRealtimeCancels((prev) =>
        prev.filter((entry) => entry.chairCode.trim().toUpperCase() !== normalized),
      );
      queryClient.setQueriesData<OrderView[]>(
        { queryKey: ["waiter", "cancelled-orders"] },
        (current) =>
          current?.map((ord) => {
            const code = (ord.chairCode ?? ord.tableCode ?? "").trim().toUpperCase();
            return code === normalized && !ord.vacatedAt
              ? { ...ord, vacatedAt: nowIso }
              : ord;
          }),
      );
      if (vacatedIds.size === 0) return;
      setVacatedCancelledOrderIds((prev) => {
        const next = new Set(prev);
        vacatedIds.forEach((id) => next.add(id));
        return next;
      });
      setDismissedCancelIds((prev) => {
        const next = new Set(prev);
        vacatedIds.forEach((id) => next.add(id));
        writeDismissedCancelIds(tenantId, next);
        return next;
      });
    },
    [
      cancelledOrdersQuery.data,
      queryClient,
      realtimeCancels,
      tenantId,
      unvacatedRealtimeCancels,
    ],
  );

  const assignedChairCodes = useMemo(() => {
    const set = new Set<string>();
    for (const table of liveTables) {
      const code = table.tableCode?.trim().toUpperCase();
      if (code) set.add(code);
    }
    return set;
  }, [liveTables]);

  const serverVacatedOrderIds = useMemo(() => {
    const set = new Set<string>();
    for (const ord of cancelledOrdersQuery.data ?? []) {
      if (ord.status === "CANCELLED" && Boolean(ord.vacatedAt)) {
        set.add(ord.id);
      }
    }
    return set;
  }, [cancelledOrdersQuery.data]);

  const cancellationsByChairCode = useMemo(() => {
    const map = new Map<string, WaiterChairCancellationNotice[]>();
    const seenIds = new Set<string>();
    const restrictToAssigned = isWaiterRole && liveTables.length > 0;
    const cutoffMs = nowMs - CANCEL_LOOKBACK_MS;

    const pushNotice = (notice: WaiterChairCancellationNotice) => {
      if (
        dismissedCancelIds.has(notice.orderId) ||
        vacatedCancelledOrderIds.has(notice.orderId) ||
        serverVacatedOrderIds.has(notice.orderId) ||
        seenIds.has(notice.orderId)
      ) {
        return;
      }
      const normalizedChair = notice.chairCode.trim().toUpperCase();
      if (!normalizedChair) return;
      if (restrictToAssigned && !assignedChairCodes.has(normalizedChair)) {
        return;
      }
      const ts = Date.parse(notice.cancelledAt);
      if (Number.isFinite(ts) && ts < cutoffMs) {
        return;
      }
      const matchingTable = liveTables.find(
        (t) => t.tableCode.trim().toUpperCase() === normalizedChair,
      );
      const mapKey = matchingTable?.tableCode ?? notice.chairCode;
      seenIds.add(notice.orderId);
      const existing = map.get(mapKey) ?? [];
      existing.push(notice);
      map.set(mapKey, existing);
    };

    for (const notice of realtimeCancels) {
      pushNotice(notice);
    }
    for (const ord of cancelledOrdersQuery.data ?? []) {
      const rawChair = (ord.chairCode ?? ord.tableCode ?? "").trim();
      if (!rawChair || ord.status !== "CANCELLED" || Boolean(ord.vacatedAt)) {
        continue;
      }
      pushNotice({
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        chairCode: rawChair,
        reason: ord.cancelReason ?? null,
        cancelledAmount: ord.grandTotal,
        cancelledAt: ord.updatedAt || ord.createdAt,
      });
    }
    return map;
  }, [
    assignedChairCodes,
    cancelledOrdersQuery.data,
    dismissedCancelIds,
    isWaiterRole,
    liveTables,
    nowMs,
    realtimeCancels,
    serverVacatedOrderIds,
    vacatedCancelledOrderIds,
  ]);

  const unvacatedCancelledChairCodes = useMemo(() => {
    const set = new Set<string>();
    const restrictToAssigned = isWaiterRole && liveTables.length > 0;
    const cutoffMs = nowMs - CANCEL_LOOKBACK_MS;

    for (const entry of unvacatedRealtimeCancels) {
      if (
        vacatedCancelledOrderIds.has(entry.orderId) ||
        serverVacatedOrderIds.has(entry.orderId)
      ) {
        continue;
      }
      const code = entry.chairCode.trim().toUpperCase();
      if (code && (!restrictToAssigned || assignedChairCodes.has(code))) {
        set.add(code);
      }
    }
    for (const notice of realtimeCancels) {
      if (
        vacatedCancelledOrderIds.has(notice.orderId) ||
        serverVacatedOrderIds.has(notice.orderId)
      ) {
        continue;
      }
      const code = notice.chairCode.trim().toUpperCase();
      if (code && (!restrictToAssigned || assignedChairCodes.has(code))) {
        set.add(code);
      }
    }
    for (const ord of cancelledOrdersQuery.data ?? []) {
      const rawChair = (ord.chairCode ?? ord.tableCode ?? "").trim().toUpperCase();
      if (
        !rawChair ||
        ord.status !== "CANCELLED" ||
        Boolean(ord.vacatedAt) ||
        vacatedCancelledOrderIds.has(ord.id)
      ) {
        continue;
      }
      if (restrictToAssigned && !assignedChairCodes.has(rawChair)) {
        continue;
      }
      const ts = Date.parse(ord.updatedAt || ord.createdAt);
      if (Number.isFinite(ts) && ts < cutoffMs) {
        continue;
      }
      set.add(rawChair);
    }
    return set;
  }, [
    assignedChairCodes,
    cancelledOrdersQuery.data,
    isWaiterRole,
    liveTables.length,
    nowMs,
    realtimeCancels,
    serverVacatedOrderIds,
    unvacatedRealtimeCancels,
    vacatedCancelledOrderIds,
  ]);

  const { customerCalls, callIdsByPrimaryId } = useMemo(() => {
    const dedupedByKey = new Map<string, CustomerCallItem>();
    const idsByPrimary = new Map<string, string[]>();
    const restrictToAssigned = isWaiterRole && liveTables.length > 0;

    for (const call of customerCallsQuery.data ?? []) {
      const rawChair = (call.chairCode ?? call.tableCode ?? "").trim().toUpperCase();
      if (restrictToAssigned && (!rawChair || !assignedChairCodes.has(rawChair))) {
        continue;
      }
      const scope = (call.chairCode ?? call.tableCode ?? call.tableLabel)
        .trim()
        .toUpperCase();
      const key =
        call.requestType === "BILL_SETTLEMENT"
          ? `${scope}:BILL_SETTLEMENT`
          : `${scope}:WAITER_CALL:${call.message.trim().toLowerCase()}`;
      const existing = dedupedByKey.get(key);
      if (existing) {
        const list = idsByPrimary.get(existing.id) ?? [existing.id];
        if (!list.includes(call.id)) list.push(call.id);
        idsByPrimary.set(existing.id, list);
        if (call.message.trim()) {
          existing.message = call.message;
        }
        continue;
      }
      const item: CustomerCallItem = {
        id: call.id,
        tableCode: call.tableCode,
        chairCode: call.chairCode ?? null,
        tableLabel: call.tableLabel,
        requestType: call.requestType,
        message: call.message,
        timestamp: new Date(call.createdAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      dedupedByKey.set(key, item);
      idsByPrimary.set(call.id, [call.id]);
    }

    return {
      customerCalls: Array.from(dedupedByKey.values()),
      callIdsByPrimaryId: idsByPrimary,
    };
  }, [assignedChairCodes, customerCallsQuery.data, isWaiterRole, liveTables.length]);

  const readyTickets = useMemo(() => {
    const byTicketId = new Map<string, WaiterKitchenTicket>();
    const restrictToAssigned = isWaiterRole && liveTables.length > 0;
    for (const ticket of readyTicketsQuery.data ?? []) {
      const ticketChair = (ticket.chairCode ?? ticket.tableCode ?? "")
        .trim()
        .toUpperCase();
      if (restrictToAssigned && (!ticketChair || !assignedChairCodes.has(ticketChair))) {
        continue;
      }
      const readyItems = getReadyKitchenItems(ticket);
      if (readyItems.length > 0 && !byTicketId.has(ticket.id)) {
        byTicketId.set(ticket.id, {
          ...ticket,
          items: readyItems,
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
    return Array.from(byTicketId.values()).sort(
      (left, right) => readyAt(right) - readyAt(left),
    );
  }, [assignedChairCodes, isWaiterRole, liveTables.length, readyTicketsQuery.data]);

  const readyItemCount = useMemo(
    () =>
      readyTickets.reduce(
        (count, ticket) => count + getReadyKitchenItems(ticket).length,
        0,
      ),
    [readyTickets],
  );

  const floorTables = useMemo(() => {
    const seenGroups = new Set<string>();
    const cards: LiveTableStatusDto[] = [];
    for (const table of liveTables) {
      const groupId = table.billGroupId;
      const groupCodes = table.billGroupChairCodes ?? [];
      if (!groupId || groupCodes.length < 2) {
        cards.push(table);
        continue;
      }
      if (seenGroups.has(groupId)) continue;
      seenGroups.add(groupId);
      const members = liveTables.filter((member) => member.billGroupId === groupId);
      const firstOrder = members.find((member) => member.orderId);
      cards.push({
        ...table,
        floorState: table.billGroupFloorState ?? "FREE",
        orderId: firstOrder?.orderId ?? null,
        orderNumber: firstOrder?.orderNumber ?? null,
        orderSource: firstOrder?.orderSource ?? null,
        itemCount: table.billGroupItemCount ?? 0,
        grandTotal: table.billGroupGrandTotal ?? 0,
        balanceDue: table.billGroupBalanceDue ?? 0,
        tableLabel: `Merged bill ${groupId.slice(0, 8)}`,
      });
    }
    return cards;
  }, [liveTables]);

  const callsByTableCode = useMemo(() => {
    const map = new Map<string, CustomerCallItem>();
    for (const call of customerCalls) {
      const member = liveTables.find((table) => table.tableCode === call.tableCode);
      const groupRepresentative = member?.billGroupId
        ? liveTables.find((table) => table.billGroupId === member.billGroupId)?.tableCode
        : undefined;
      const key = groupRepresentative ?? call.tableCode;
      const existing = map.get(key);
      if (!existing || (existing.requestType !== "BILL_SETTLEMENT" && call.requestType === "BILL_SETTLEMENT")) {
        map.set(key, call);
      }
    }
    return map;
  }, [customerCalls, liveTables]);

  const countsByFilter = useMemo(() => {
    const counts: Record<FloorFilterTab, number> = {
      ALL: floorTables.length,
      FREE: 0,
      COOKING: 0,
      READY: 0,
      BILL_DUE: 0,
      VACATE_PENDING: 0,
      CALLS: 0,
    };
    for (const table of floorTables) {
      if (callsByTableCode.has(table.tableCode)) counts.CALLS += 1;
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
        counts.COOKING += 1;
      } else if (table.floorState === "READY") counts.READY += 1;
      else if (table.floorState === "BILL_DUE") counts.BILL_DUE += 1;
      else if (table.floorState === "VACATE_PENDING") counts.VACATE_PENDING += 1;
    }
    return counts;
  }, [floorTables, callsByTableCode]);

  const filteredTables = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return floorTables.filter((table) => {
      const hasCall = callsByTableCode.has(table.tableCode);
      if (!matchesFloorFilter(table.floorState, filterTab, hasCall)) return false;
      if (needle) {
        const groupCodes = table.billGroupChairCodes ?? [];
        const groupSearch = table.billGroupId && groupCodes.length > 1
          ? `${groupCodes.join(" ")} ${(table.billGroupWaiterNames ?? []).join(" ")} ${table.billGroupId}`
          : `${table.tableCode} ${getWaiterFloorChairSearchText(table.tableCode)}`;
        const hay = `${groupSearch} ${table.tableLabel} ${table.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [floorTables, callsByTableCode, filterTab, searchQuery]);

  const attendCustomerCallMutation = useMutation({
    mutationFn: async (callId: string) => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — customer call actions are paused until back online.");
      }
      const ids = callIdsByPrimaryId.get(callId) ?? [callId];
      let latest = await attendCustomerCall(ids[0]);
      for (const extraId of ids.slice(1)) {
        try {
          latest = await attendCustomerCall(extraId);
        } catch {
          // Non-blocking if a duplicate call was already attended concurrently
        }
      }
      return latest;
    },
    onSuccess: async (_latest, callId) => {
      const attendedIds = new Set(callIdsByPrimaryId.get(callId) ?? [callId]);
      queryClient.setQueriesData<CustomerCallItem[]>(
        { queryKey: WAITER_CUSTOMER_CALLS_KEY },
        (current) => current?.filter((call) => !attendedIds.has(call.id)),
      );
      await queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
      onToast({ kind: "success", text: "Customer assistance call attended." });
    },
    onError: (err) => {
      onToast({
        kind: "error",
        text: extractWaiterApiErrorMessage(err, "Unable to attend customer call."),
      });
    },
  });

  const serveReadyItemMutation = useMutation({
    mutationFn: ({ ticketId, itemId }: { ticketId: string; itemId: string }) => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — serving updates are paused until back online.");
      }
      return updateKitchenItemStatus(ticketId, itemId, "SERVED");
    },
    onSuccess: async (updatedTicket, variables) => {
      const updateMatchingTicket = (tickets?: WaiterKitchenTicket[]) =>
        tickets?.map((currentTicket) => {
          const sameTicket =
            currentTicket.id === variables.ticketId ||
            currentTicket.id === updatedTicket.id ||
            Boolean(updatedTicket.orderId && currentTicket.orderId === updatedTicket.orderId) ||
            currentTicket.orderNumber === updatedTicket.orderNumber;
          if (!sameTicket) return currentTicket;
          return {
            ...currentTicket,
            kitchenStatus: updatedTicket.kitchenStatus,
            kitchenUpdatedAt: updatedTicket.kitchenUpdatedAt,
            items: currentTicket.items.map((item) => {
              const savedItem = updatedTicket.items.find((c) => c.id === item.id);
              if (item.id !== variables.itemId) {
                return savedItem ? { ...item, ...savedItem } : item;
              }
              return { ...item, ...savedItem, kitchenStatus: savedItem?.kitchenStatus ?? "SERVED" };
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
      onToast({ kind: "success", text: "Ready item marked Served." });
    },
    onError: (err) => {
      onToast({
        kind: "error",
        text: extractWaiterApiErrorMessage(err, "Unable to mark item as served."),
      });
    },
  });

  return {
    isOnline,
    isRealtimeConnected,
    liveTablesQuery,
    readyTicketsQuery,
    customerCallsQuery,
    customerCalls,
    cancellationsByChairCode,
    unvacatedCancelledChairCodes,
    dismissChairCancellation,
    dismissChairCancellationsForChair,
    liveTables,
    floorTables,
    readyTickets,
    readyItemCount,
    callsByTableCode,
    countsByFilter,
    filteredTables,
    attendCustomerCallMutation,
    serveReadyItemMutation,
  };
}

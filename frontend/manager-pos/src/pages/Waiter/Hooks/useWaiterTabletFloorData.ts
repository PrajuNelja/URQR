import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import { updateKitchenItemStatus } from "../../Kitchen/kitchenApi";
import { useKitchenRealtime } from "../../Kitchen/Hooks/useKitchenRealtime";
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
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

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

  const flushWaiterInvalidation = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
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

  useCentrifugo({
    enabled: realtimeEnabled,
    onOrder: invalidateWaiterQueries,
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

  const assignedChairCodes = useMemo(() => {
    const set = new Set<string>();
    for (const table of liveTables) {
      const code = table.tableCode?.trim().toUpperCase();
      if (code) set.add(code);
    }
    return set;
  }, [liveTables]);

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

  const callsByTableCode = useMemo(() => {
    const map = new Map<string, CustomerCallItem>();
    for (const call of customerCalls) {
      const existing = map.get(call.tableCode);
      if (!existing || (existing.requestType !== "BILL_SETTLEMENT" && call.requestType === "BILL_SETTLEMENT")) {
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
      VACATE_PENDING: 0,
      CALLS: 0,
    };
    for (const table of liveTables) {
      if (callsByTableCode.has(table.tableCode)) counts.CALLS += 1;
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
        counts.COOKING += 1;
      } else if (table.floorState === "READY") counts.READY += 1;
      else if (table.floorState === "BILL_DUE") counts.BILL_DUE += 1;
      else if (table.floorState === "VACATE_PENDING") counts.VACATE_PENDING += 1;
    }
    return counts;
  }, [liveTables, callsByTableCode]);

  const filteredTables = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return liveTables.filter((table) => {
      const hasCall = callsByTableCode.has(table.tableCode);
      if (!matchesFloorFilter(table.floorState, filterTab, hasCall)) return false;
      if (needle) {
        const chairAliases = getWaiterFloorChairSearchText(table.tableCode);
        const hay =
          `${table.tableCode} ${chairAliases} ${table.tableLabel} ${table.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [liveTables, callsByTableCode, filterTab, searchQuery]);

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
    liveTables,
    readyTickets,
    readyItemCount,
    callsByTableCode,
    countsByFilter,
    filteredTables,
    attendCustomerCallMutation,
    serveReadyItemMutation,
  };
}

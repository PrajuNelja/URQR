import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import { updateKitchenItemStatus } from "../../Kitchen/kitchenApi";
import { useKitchenRealtime } from "../../Kitchen/Hooks/useKitchenRealtime";
import { useCentrifugo } from "../../Table_Management/Hooks/useCentrifugo";
import {
  getWaiterFloorChairSearchText,
  matchesFloorFilter,
} from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  attendCustomerCall,
  extractWaiterApiErrorMessage,
  fetchCustomerCalls,
  fetchLiveTables,
  fetchReadyKitchenTickets,
  getReadyKitchenItems,
} from "../Services/WaiterTabletApi";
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

  const invalidateWaiterQueries = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_ORDER_DETAIL_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_TABLE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: WAITER_CUSTOMER_CALLS_KEY });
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
    enabled: realtimeEnabled && !isWaiterRole,
    onKitchenEvent: invalidateWaiterQueries,
    onOrderCancelled: invalidateWaiterQueries,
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
        if (msg.toLowerCase().includes("permission")) return [];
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
        chairCode: call.chairCode ?? null,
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
          createdAt: table.createdAt ?? table.updatedAt ?? new Date().toISOString(),
          kitchenUpdatedAt: table.updatedAt ?? undefined,
          orderSource: table.orderSource,
          tableCode: table.tableCode,
          chairCode: table.chairCode ?? table.tableCode,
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

  const callsByTableCode = useMemo(() => {
    const map = new Map<string, CustomerCallItem>();
    for (const call of customerCalls) {
      if (!map.has(call.tableCode)) map.set(call.tableCode, call);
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
      if (callsByTableCode.has(table.tableCode)) counts.CALLS += 1;
      if (table.floorState === "FREE") counts.FREE += 1;
      else if (table.floorState === "COOKING" || table.floorState === "OCCUPIED") {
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
    mutationFn: (callId: string) => attendCustomerCall(callId),
    onSuccess: async () => {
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
    mutationFn: ({ ticketId, itemId }: { ticketId: string; itemId: string }) =>
      updateKitchenItemStatus(ticketId, itemId, "SERVED"),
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

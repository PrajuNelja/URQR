import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { type OrderView } from "../../Table_Management/Types/Orders";
import { updateKitchenItemStatus } from "../../Kitchen/kitchenApi";
import { formatWaiterFloorChairLabel } from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  extractWaiterApiErrorMessage,
  fetchKitchenTickets,
  fetchOpenTableOrders,
  fetchWaiterOrderDetail,
} from "../Services/WaiterTabletApi";
import type {
  CustomerCallItem,
  LiveTableStatusDto,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

import { useWaiterTabletOrderPayment } from "./useWaiterTabletOrderPayment";
import {
  buildTableKitchenTickets,
  groupKitchenTicketsByOrder,
  isOrderServed,
  orderBalanceDue,
  ticketHasServedItems,
} from "./waiterTabletOrderHelpers";

export interface UseWaiterTabletOrderSheetParams {
  table: LiveTableStatusDto | null;
  liveTables: LiveTableStatusDto[];
  activeCall?: CustomerCallItem | null;
  onClose: () => void;
  onVacateTable?: (tableCode: string) => void;
  onOrderSuccess?: (message: string) => void;
}

export function useWaiterTabletOrderSheet({
  table,
  liveTables,
  activeCall = null,
  onClose,
  onVacateTable,
  onOrderSuccess,
}: UseWaiterTabletOrderSheetParams) {
  const queryClient = useQueryClient();
  const currentSessionKey = table
    ? `${table.tableCode}:${table.orderId ?? "FREE"}`
    : null;

  const [submitErrorState, setSubmitErrorState] = useState<{
    sessionKey: string | null;
    message: string | null;
  }>({ sessionKey: currentSessionKey, message: null });
  const [servedTicketHistory, setServedTicketHistory] = useState<WaiterKitchenTicket[]>([]);

  const submitError =
    submitErrorState.sessionKey === currentSessionKey
      ? submitErrorState.message
      : null;

  const setSubmitError = useCallback(
    (message: string | null) => {
      setSubmitErrorState({ sessionKey: currentSessionKey, message });
    },
    [currentSessionKey],
  );

  const activeServedTicketHistory = useMemo(() => {
    const freeTableCodes = new Set(
      liveTables
        .filter((liveTable) => liveTable.floorState === "FREE")
        .map((liveTable) => liveTable.tableCode.trim().toLocaleLowerCase()),
    );
    if (freeTableCodes.size === 0) return servedTicketHistory;
    return servedTicketHistory.filter((ticket) => {
      const tableCode = (
        ticket.chairCode ??
        ticket.tableCode ??
        ticket.tableNumber
      )
        ?.trim()
        .toLocaleLowerCase();
      return !tableCode || !freeTableCodes.has(tableCode);
    });
  }, [liveTables, servedTicketHistory]);

  const isOccupied = Boolean(table?.orderId && table.floorState !== "FREE");
  const orderId = isOccupied ? table?.orderId ?? null : null;

  const orderDetailQuery = useQuery({
    queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => fetchWaiterOrderDetail(orderId!, signal),
    refetchInterval: orderId ? 2_000 : false,
  });

  const tableOrdersQuery = useQuery({
    queryKey: [...WAITER_TABLE_ORDERS_KEY, table?.tableCode ?? "none"],
    enabled: Boolean(table?.tableCode),
    queryFn: ({ signal }) => fetchOpenTableOrders(table!.tableCode, signal),
    refetchInterval: table?.tableCode ? 2_000 : false,
  });

  const kitchenTicketsQuery = useQuery({
    queryKey: [...WAITER_KITCHEN_TICKETS_KEY, orderId],
    enabled: Boolean(table?.tableCode),
    queryFn: ({ signal }) => fetchKitchenTickets(signal),
    refetchInterval: table?.tableCode ? 2_000 : false,
  });

  const existingOrder = orderDetailQuery.data;
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? table?.paymentStatus ?? null;
  const resolvedKitchenStatus =
    existingOrder?.kitchenStatus ?? table?.kitchenStatus ?? null;

  const existingLines =
    existingOrder?.items && existingOrder.items.length > 0
      ? existingOrder.items
      : (table?.items ?? []).map((line, index) => ({
        id: line.id ?? `${table?.tableCode ?? "tbl"}-line-${index}`,
        menuItemId: line.menuItemId ?? null,
        name: line.name,
        price: line.price ?? 0,
        quantity: line.quantity,
        discount: 0,
        cgst: 0,
        sgst: 0,
        vat: 0,
        lineTotal: line.lineTotal ?? (line.price ?? 0) * line.quantity,
      }));

  const currentOrderTickets = useMemo(
    () =>
      (kitchenTicketsQuery.data ?? []).filter(
        (ticket) =>
          (ticket.orderId ?? ticket.id) === orderId ||
          Boolean(
            existingOrder?.orderNumber &&
            ticket.orderNumber === existingOrder.orderNumber,
          ),
      ),
    [existingOrder, kitchenTicketsQuery.data, orderId],
  );

  const tableOrders = useMemo(
    () => tableOrdersQuery.data ?? [],
    [tableOrdersQuery.data],
  );
  const outstandingOrders = useMemo(
    () =>
      (tableOrdersQuery.isSuccess ? tableOrders : []).filter(
        (order) => order.paymentStatus !== "PAID" && orderBalanceDue(order) > 0,
      ),
    [tableOrders, tableOrdersQuery.isSuccess],
  );
  const hasOutstandingTableBalance = outstandingOrders.length > 0;
  const tableOrderIds = useMemo(
    () =>
      new Set(
        (tableOrdersQuery.isSuccess
          ? outstandingOrders.map((order) => order.id)
          : [orderId]
        ).filter((value): value is string => Boolean(value)),
      ),
    [orderId, outstandingOrders, tableOrdersQuery.isSuccess],
  );
  const tableOrderNumbers = useMemo(
    () =>
      new Set(
        (tableOrdersQuery.isSuccess
          ? outstandingOrders.map((order) => order.orderNumber)
          : [existingOrder?.orderNumber, table?.orderNumber]
        )
          .filter((value): value is string => Boolean(value))
          .map((value) => value.trim().toLocaleLowerCase()),
      ),
    [existingOrder?.orderNumber, outstandingOrders, table?.orderNumber, tableOrdersQuery.isSuccess],
  );

  const tableKitchenTickets = useMemo(
    () =>
      buildTableKitchenTickets({
        tableCode: table?.tableCode,
        servedTicketHistory: activeServedTicketHistory,
        kitchenTickets: kitchenTicketsQuery.data ?? [],
        outstandingOrders,
        tableOrdersSuccess: tableOrdersQuery.isSuccess,
        tableOrderIds,
        tableOrderNumbers,
        hasOutstandingTableBalance,
      }),
    [
      hasOutstandingTableBalance,
      kitchenTicketsQuery.data,
      outstandingOrders,
      activeServedTicketHistory,
      table?.tableCode,
      tableOrdersQuery.isSuccess,
      tableOrderIds,
      tableOrderNumbers,
    ],
  );

  const groupedKitchenOrders = useMemo(
    () => groupKitchenTicketsByOrder(tableKitchenTickets),
    [tableKitchenTickets],
  );

  const orderIsServed = (order: OrderView) =>
    isOrderServed({
      order,
      tableKitchenTickets,
      currentOrderId: orderId,
      resolvedKitchenStatus,
    });

  const servedOutstandingOrders = outstandingOrders.filter(orderIsServed);
  const allTableOrdersServed =
    outstandingOrders.length > 0 &&
    servedOutstandingOrders.length === outstandingOrders.length;
  const tableBalanceTotal = outstandingOrders.reduce(
    (total, order) => total + orderBalanceDue(order),
    0,
  );

  const invalidateFloorQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
      queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
      queryClient.invalidateQueries({ queryKey: WAITER_READY_TICKETS_KEY }),
      queryClient.invalidateQueries({
        queryKey: [...WAITER_TABLE_ORDERS_KEY, table?.tableCode ?? "none"],
      }),
      ...(orderId
        ? [
          queryClient.invalidateQueries({
            queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
          }),
        ]
        : []),
    ]);
  };

  const rememberServedTickets = (tickets: WaiterKitchenTicket[]) => {
    const servedTickets = tickets.filter(ticketHasServedItems);
    if (servedTickets.length === 0) return;
    setServedTicketHistory((current) => {
      const byId = new Map(current.map((ticket) => [ticket.id, ticket]));
      for (const ticket of servedTickets) {
        byId.set(ticket.id, {
          ...ticket,
          tableCode: ticket.tableCode ?? table?.tableCode ?? null,
        });
      }
      return Array.from(byId.values());
    });
  };

  const serveItemMutation = useMutation({
    mutationFn: ({ ticketId, itemId }: { ticketId: string; itemId: string }) =>
      updateKitchenItemStatus(ticketId, itemId, "SERVED"),
    onSuccess: async (ticket, variables) => {
      rememberServedTickets([ticket]);
      queryClient.setQueriesData<WaiterKitchenTicket[]>(
        { queryKey: WAITER_KITCHEN_TICKETS_KEY },
        (tickets) => tickets?.map((t) => (t.id === ticket.id ? ticket : t)),
      );
      setSubmitError(null);
      await invalidateFloorQueries();
      const servedItem = ticket.items.find((item) => item.id === variables.itemId);
      const chairLabel = table?.tableCode
        ? formatWaiterFloorChairLabel(table.tableCode)
        : "";
      onOrderSuccess?.(`${servedItem?.name ?? "Item"} served at ${chairLabel}.`);
    },
    onError: (err) => {
      setSubmitError(
        extractWaiterApiErrorMessage(err, "Failed to mark item as served."),
      );
    },
  });

  const serveAllMutation = useMutation({
    mutationFn: async (request: {
      orderNumber: string;
      items: Array<{ ticketId: string; itemId: string }>;
    }) => {
      const updatedTickets = new Map<string, WaiterKitchenTicket>();
      for (const item of request.items) {
        const updatedTicket = await updateKitchenItemStatus(
          item.ticketId,
          item.itemId,
          "SERVED",
        );
        updatedTickets.set(updatedTicket.id, updatedTicket);
      }
      return Array.from(updatedTickets.values());
    },
    onSuccess: async (updatedTickets, request) => {
      rememberServedTickets(updatedTickets);
      const updatedById = new Map(updatedTickets.map((ticket) => [ticket.id, ticket]));
      queryClient.setQueriesData<WaiterKitchenTicket[]>(
        { queryKey: WAITER_KITCHEN_TICKETS_KEY },
        (tickets) =>
          tickets?.map((ticket) => updatedById.get(ticket.id) ?? ticket),
      );
      setSubmitError(null);
      await invalidateFloorQueries();
      onOrderSuccess?.(
        `All ${request.items.length} ready item(s) served for order #${request.orderNumber}.`,
      );
    },
    onError: (err) => {
      setSubmitError(
        extractWaiterApiErrorMessage(err, "Failed to serve all ready items."),
      );
    },
  });

  const payment = useWaiterTabletOrderPayment({
    table,
    currentSessionKey,
    activeCallId: activeCall?.id ?? null,
    activeCallRequestType: activeCall?.requestType ?? null,
    outstandingOrders,
    servedOutstandingOrders,
    allTableOrdersServed,
    orderIsServed,
    setServedTicketHistory,
    invalidateFloorQueries,
    onClose,
    onVacateTable,
    onOrderSuccess,
  });

  return {
    submitError,
    ...payment,
    isOccupied,
    orderDetailQuery,
    tableOrdersQuery,
    kitchenTicketsQuery,
    existingOrder,
    resolvedPaymentStatus,
    resolvedKitchenStatus,
    existingLines,
    currentOrderTickets,
    outstandingOrders,
    tableKitchenTickets,
    groupedKitchenOrders,
    orderIsServed,
    allTableOrdersServed,
    tableBalanceTotal,
    serveItemMutation,
    serveAllMutation,
  };
}

import { useCallback, useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "../../../lib/authStore";
import { listOrderCourses } from "../../Table_Management/Components/Operations/operationsApi";
import { type OrderView } from "../../Table_Management/Types/Orders";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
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
  fetchOpenChairGroupOrders,
  fetchWaiterOrderDetail,
} from "../Services/WaiterTabletApi";
import {
  fetchChairOperationSession,
  WAITER_CHAIR_SESSION_KEY,
} from "../Services/waiterChairOperationsApi";
import {
  readWaiterOfflineCache,
  writeWaiterOfflineCache,
} from "../Services/WaiterOfflineCache";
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
  onPaymentSettled?: () => void;
  onVacateTable?: (tableCode: string) => void;
  onOrderSuccess?: (message: string) => void;
}

export function useWaiterTabletOrderSheet({
  table,
  liveTables,
  activeCall = null,
  onClose,
  onPaymentSettled,
  onVacateTable,
  onOrderSuccess,
}: UseWaiterTabletOrderSheetParams) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const isOnline = useNetworkStatus();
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

  const chairSessionQuery = useQuery({
    queryKey: [...WAITER_CHAIR_SESSION_KEY, table?.chairCode ?? "none"],
    enabled: Boolean(table?.chairCode && isOnline),
    networkMode: "offlineFirst",
    queryFn: ({ signal }) => fetchChairOperationSession(table!.chairCode!, signal),
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: table?.chairCode && isOnline ? 2_000 : false,
  });

  const groupCodes = chairSessionQuery.data?.billGroupChairCodes;
  const currentCode = table?.chairCode || table?.tableCode;
  const billGroupChairCodes = chairSessionQuery.data?.billGroupId && groupCodes?.length
    ? groupCodes
    : currentCode ? [currentCode] : [];

  const orderDetailQuery = useQuery({
    queryKey: [...WAITER_ORDER_DETAIL_KEY, orderId],
    enabled: Boolean(orderId && isOnline),
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      const detail = await fetchWaiterOrderDetail(orderId!, signal);
      if (orderId) {
        writeWaiterOfflineCache(tenantId, { orderDetails: { [orderId]: detail } });
      }
      return detail;
    },
    placeholderData: (prev) =>
      prev ?? (orderId ? readWaiterOfflineCache(tenantId).orderDetails?.[orderId] : undefined),
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: orderId && isOnline ? 2_000 : false,
  });

  const tableOrdersQuery = useQuery({
    queryKey: [
      ...WAITER_TABLE_ORDERS_KEY,
      table?.tableCode ?? "none",
      chairSessionQuery.data?.billGroupId ?? "single-chair",
    ],
    enabled: Boolean(table?.tableCode && isOnline),
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      const orders = await fetchOpenChairGroupOrders(billGroupChairCodes, signal);
      if (table?.tableCode) {
        writeWaiterOfflineCache(tenantId, {
          tableOrders: { [table.tableCode]: orders },
        });
      }
      return orders;
    },
    placeholderData: (prev) =>
      table?.floorState === "FREE" && !table?.orderId
        ? []
        : prev ??
          (table?.tableCode
            ? readWaiterOfflineCache(tenantId).tableOrders?.[table.tableCode]
            : undefined),
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: table?.tableCode && isOnline ? 2_000 : false,
  });

  const kitchenTicketsQuery = useQuery({
    queryKey: [...WAITER_KITCHEN_TICKETS_KEY, orderId],
    enabled: Boolean(table?.tableCode && isOnline),
    networkMode: "offlineFirst",
    queryFn: async ({ signal }) => {
      const tickets = await fetchKitchenTickets(signal);
      writeWaiterOfflineCache(tenantId, { kitchenTickets: tickets });
      return tickets;
    },
    placeholderData: (prev) =>
      prev ?? readWaiterOfflineCache(tenantId).kitchenTickets,
    staleTime: 0,
    refetchOnMount: isOnline ? "always" : false,
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    refetchInterval: table?.tableCode && isOnline ? 2_000 : false,
  });

  const existingOrder =
    orderDetailQuery.data?.status === "CANCELLED"
      ? undefined
      : orderDetailQuery.data;
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? table?.paymentStatus ?? null;
  const resolvedKitchenStatus =
    existingOrder?.kitchenStatus ?? table?.kitchenStatus ?? null;

  const existingLines =
    existingOrder?.items && existingOrder.items.length > 0
      ? existingOrder.items
      : table?.orderStatus === "CANCELLED" || table?.floorState === "FREE"
        ? []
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
    () =>
      (tableOrdersQuery.data ?? []).filter(
        (order) => order.status !== "CANCELLED",
      ),
    [tableOrdersQuery.data],
  );
  const outstandingOrders = useMemo(
    () =>
      (tableOrdersQuery.isSuccess ? tableOrders : []).filter(
        (order) => order.paymentStatus !== "PAID" && orderBalanceDue(order) > 0,
      ),
    [tableOrders, tableOrdersQuery.isSuccess],
  );
  // Share the course control's cache. A held line is stored as QUEUED but is
  // deliberately absent from both kitchen boards until it is released.
  const courseQueries = useQueries({
    queries: outstandingOrders.map((order) => ({
      queryKey: ["order-courses", order.id],
      queryFn: () => listOrderCourses(order.id),
      enabled: isOnline,
      staleTime: 10_000,
    })),
  });
  const heldItemIds = new Set(outstandingOrders.flatMap((order, index) => {
    const courses = courseQueries[index]?.data;
    return order.items.filter((item) =>
      !item.cancelledAt && courses?.some((course) =>
        course.courseNumber === item.courseNumber && course.state === "HELD",
      ),
    ).map((item) => item.id);
  }));
  const hasOutstandingTableBalance = outstandingOrders.length > 0;
  const isOccupiedChair =
    tableOrdersQuery.isSuccess
      ? outstandingOrders.length > 0
      : Boolean(table?.orderId && table.floorState !== "FREE");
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
  const tableBalanceTotal = Number(
    outstandingOrders
      .reduce((total, order) => total + orderBalanceDue(order), 0)
      .toFixed(2),
  );

  const ticketItemCount = tableKitchenTickets.reduce(
    (sum, ticket) =>
      sum + ticket.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
    0,
  );
  const outstandingLinesCount = outstandingOrders.reduce(
    (sum, order) =>
      sum + order.items.reduce((itemSum, line) => itemSum + line.quantity, 0),
    0,
  );
  const existingLinesCount = existingLines.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );

  const chairBillGrandTotal = tableOrdersQuery.isSuccess
    ? tableBalanceTotal
    : existingOrder?.grandTotal ?? table?.grandTotal ?? 0;
  const chairBillSubtotal = tableOrdersQuery.isSuccess
    ? Number(
        outstandingOrders
          .reduce((total, order) => total + order.subtotal, 0)
          .toFixed(2),
      )
    : existingOrder?.subtotal;
  const chairBillTaxTotal = tableOrdersQuery.isSuccess
    ? Number(
        outstandingOrders
          .reduce((total, order) => total + order.taxTotal, 0)
          .toFixed(2),
      )
    : existingOrder?.taxTotal;
  const chairBillDiscountTotal = tableOrdersQuery.isSuccess
    ? Number(
        outstandingOrders
          .reduce((total, order) => total + (order.discountTotal ?? 0), 0)
          .toFixed(2),
      )
    : existingOrder?.discountTotal ?? 0;
  const chairBillPaidTotal = tableOrdersQuery.isSuccess
    ? Number(
        outstandingOrders
          .reduce((total, order) => total + (order.paidAmount ?? 0), 0)
          .toFixed(2),
      )
    : existingOrder?.paidAmount ?? 0;
  const chairBillItemCount = tableOrdersQuery.isSuccess
    ? outstandingLinesCount || ticketItemCount
    : existingLinesCount || ticketItemCount || table?.itemCount || 0;
  const chairBillOrderNumbers = tableOrdersQuery.isSuccess
    ? outstandingOrders.map((order) => order.orderNumber)
    : existingOrder?.orderNumber
      ? [existingOrder.orderNumber]
      : table?.orderNumber
        ? [table.orderNumber]
        : [];
  const chairBillLines = tableOrdersQuery.isSuccess
    ? outstandingOrders.flatMap((order) => order.items)
    : existingLines;
  const chairBillPaymentStatus = tableOrdersQuery.isSuccess
    ? outstandingOrders.length === 0 && tableOrders.length > 0
      ? ("PAID" as const)
      : outstandingOrders.some(
            (order) =>
              order.paymentStatus === "PARTIAL" || (order.paidAmount ?? 0) > 0,
          )
        ? ("PARTIAL" as const)
        : outstandingOrders.length > 0
          ? ("UNPAID" as const)
          : null
    : resolvedPaymentStatus;

  const invalidateFloorQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: WAITER_LIVE_TABLES_KEY }),
      queryClient.invalidateQueries({ queryKey: WAITER_KITCHEN_TICKETS_KEY }),
      ...tableOrders.map((order) =>
        queryClient.invalidateQueries({ queryKey: ["order-courses", order.id] }),
      ),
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
    mutationFn: async ({ ticketId, itemId }: { ticketId: string; itemId: string }) => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — serving updates are paused until back online.");
      }
      return (await updateKitchenItemStatus(ticketId, itemId, "SERVED")) as WaiterKitchenTicket;
    },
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
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — serving updates are paused until back online.");
      }
      const updatedTickets = new Map<string, WaiterKitchenTicket>();
      for (const item of request.items) {
        const updatedTicket = (await updateKitchenItemStatus(
          item.ticketId,
          item.itemId,
          "SERVED",
        )) as WaiterKitchenTicket;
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
    activeCallMessage: activeCall?.message ?? null,
    outstandingOrders,
    servedOutstandingOrders,
    allTableOrdersServed,
    orderIsServed,
    setServedTicketHistory,
    invalidateFloorQueries,
    onClose,
    onPaymentSettled,
    onVacateTable,
    onOrderSuccess,
  });

  return {
    isOnline,
    submitError,
    ...payment,
    isOccupied: isOccupiedChair,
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
    chairBillGrandTotal,
    chairBillSubtotal,
    chairBillDiscountTotal,
    chairBillTaxTotal,
    chairBillPaidTotal,
    chairBillItemCount,
    chairBillOrderNumbers,
    chairBillLines,
    heldItemIds,
    chairBillPaymentStatus,
    serveItemMutation,
    serveAllMutation,
  };
}

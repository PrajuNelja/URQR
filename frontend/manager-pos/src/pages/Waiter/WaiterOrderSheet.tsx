import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  BellRing,
  Check,
  CheckCheck,
  CreditCard,
  Info,
  Minus,
  Plus,
  QrCode,
  Smartphone,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";

import { Button } from "../../components/Buttons/Button";
import { recordPayment } from "../Table_Management/Components/Billing/orderApi";
import { formatInr, type OrderView } from "../Table_Management/Types/Orders";
import { updateKitchenItemStatus } from "../Kitchen/kitchenApi";
import {
  FLOOR_STATE_META,
  getOrderSourceMeta,
  type CustomerCallItem,
} from "./floorStatusConfig";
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
  type LiveTableStatusDto,
  type WaiterKitchenTicket,
} from "./waiterApi";

export type PaymentSettlementMode = "UPI" | "CASH" | "CARD";

function orderBalanceDue(order: OrderView): number {
  const due =
    order.balanceDue ??
    Math.max(0, Number((order.grandTotal - (order.paidAmount ?? 0)).toFixed(2)));
  return Math.round(due * 100) / 100;
}

export interface WaiterOrderSheetProps {
  table: LiveTableStatusDto | null;
  liveTables?: LiveTableStatusDto[];
  chairs?: number;
  occupiedChairs?: number;
  occupiedChairIndexes?: number[];
  activeCall?: CustomerCallItem | null;
  onClose: () => void;
  onOpenFullMenu?: (tableCode: string) => void;
  onAdjustChairs?: (tableCode: string, delta: number) => void;
  onToggleChairSeat?: (tableCode: string, chairIndex: number) => void;
  onVacateTable?: (tableCode: string) => void;
  onAttendCall?: (callId: string) => void;
  onOrderSuccess?: (message: string) => void;
}

function buildIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function kitchenStatusLabel(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "QUEUED":
      return "Queued";
    case "PREPARING":
      return "Cooking";
    case "READY":
      return "Ready";
    case "SERVED":
      return "Served";
  }
}

function kitchenStatusClassName(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "QUEUED":
      return "bg-[#FFFDF9] text-[#78695B] border-[#E6DEC8]";
    case "PREPARING":
      return "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]";
    case "READY":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
    case "SERVED":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
  }
}

function ticketHasServedItems(ticket: WaiterKitchenTicket): boolean {
  return ticket.items.some(
    (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED",
  );
}

export function WaiterOrderSheet({
  table,
  liveTables = [],
  chairs = 4,
  occupiedChairs = 0,
  occupiedChairIndexes = [],
  activeCall = null,
  onClose,
  onOpenFullMenu,
  onAdjustChairs,
  onToggleChairSeat,
  onVacateTable,
  onAttendCall,
  onOrderSuccess,
}: WaiterOrderSheetProps) {
  const queryClient = useQueryClient();
  const seatedChairIndexes = useMemo(
    () => new Set(
      occupiedChairIndexes.length > 0
        ? occupiedChairIndexes
        : Array.from({ length: occupiedChairs }, (_, index) => index),
    ),
    [occupiedChairIndexes, occupiedChairs],
  );

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeTableSessionKey, setActiveTableSessionKey] = useState<string | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showServedOrderPicker, setShowServedOrderPicker] = useState(false);
  const [paymentOrderIds, setPaymentOrderIds] = useState<string[]>([]);
  const [paymentMode, setPaymentMode] = useState<PaymentSettlementMode>("UPI");
  const [servedTicketHistory, setServedTicketHistory] = useState<WaiterKitchenTicket[]>([]);
  const [cashTendered, setCashTendered] = useState<string>("");
  const [paymentRef, setPaymentRef] = useState<string>("");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const payIdempotencyRef = useRef(
    new Map<string, { signature: string; key: string }>(),
  );

  const currentSessionKey = table
    ? `${table.tableCode}:${table.orderId ?? "FREE"}`
    : null;

  useEffect(() => {
    payIdempotencyRef.current.clear();
  }, [currentSessionKey]);

  const [prevFreeTableSignature, setPrevFreeTableSignature] = useState<string | null>(null);
  const freeTableSignature = liveTables
    .filter((liveTable) => liveTable.floorState === "FREE")
    .map((liveTable) => liveTable.tableCode.trim().toLocaleLowerCase())
    .sort()
    .join(",");
  if (freeTableSignature !== prevFreeTableSignature) {
    setPrevFreeTableSignature(freeTableSignature);
    if (freeTableSignature.length > 0) {
      const freeTableCodes = new Set(freeTableSignature.split(","));
      setServedTicketHistory((current) =>
        current.filter((ticket) => {
          const tableCode = (ticket.tableCode ?? ticket.tableNumber)?.trim().toLocaleLowerCase();
          return !tableCode || !freeTableCodes.has(tableCode);
        }),
      );
    }
  }

  if (currentSessionKey !== activeTableSessionKey) {
    setActiveTableSessionKey(currentSessionKey);
    setSubmitError(null);
    setShowPaymentModal(false);
    setShowServedOrderPicker(false);
    setPaymentOrderIds([]);
    setPaymentMode("UPI");
    setCashTendered("");
    setPaymentRef("");
    setPaymentError(null);
  }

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
  const resolvedOrderStatus =
    existingOrder?.status ?? table?.orderStatus ?? (isOccupied ? "OPEN" : null);
  const resolvedPaymentStatus =
    existingOrder?.paymentStatus ?? table?.paymentStatus ?? null;
  const resolvedKitchenStatus =
    existingOrder?.kitchenStatus ?? table?.kitchenStatus ?? null;
  const canEditOrder =
    !isOccupied ||
    (resolvedOrderStatus === "OPEN" &&
      (resolvedPaymentStatus === null || resolvedPaymentStatus === "UNPAID"));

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
  const tableKitchenTickets = useMemo(() => {
    const belongsToOutstandingOrder = (ticket: WaiterKitchenTicket) => {
      const ticketOrderId = ticket.orderId ?? ticket.id;
      return (
        tableOrderIds.has(ticketOrderId) ||
        tableOrderNumbers.has(ticket.orderNumber.trim().toLocaleLowerCase())
      );
    };
    const isForTable = (ticket: WaiterKitchenTicket) => {
      const ticketOrderId = ticket.orderId ?? ticket.id;
      const tableCode = table?.tableCode.trim().toLocaleLowerCase();
      return (
        Boolean(tableCode && ticket.tableCode?.trim().toLocaleLowerCase() === tableCode) ||
        Boolean(tableCode && ticket.tableNumber?.trim().toLocaleLowerCase() === tableCode) ||
        tableOrderIds.has(ticketOrderId) ||
        tableOrderNumbers.has(ticket.orderNumber.trim().toLocaleLowerCase())
      );
    };
    const ticketsById = new Map<string, WaiterKitchenTicket>();
    for (const ticket of servedTicketHistory) {
      if (
        isForTable(ticket) &&
        ticketHasServedItems(ticket) &&
        (!tableOrdersQuery.isSuccess || belongsToOutstandingOrder(ticket))
      ) {
        ticketsById.set(ticket.id, ticket);
      }
    }
    for (const ticket of kitchenTicketsQuery.data ?? []) {
      if (
        isForTable(ticket) &&
        (!tableOrdersQuery.isSuccess || belongsToOutstandingOrder(ticket))
      ) {
        ticketsById.set(ticket.id, ticket);
      }
    }
    if (tableOrdersQuery.isSuccess) {
      for (const order of outstandingOrders) {
        if (order.kitchenStatus !== "SERVED" || order.items.length === 0) continue;
        const hasOrderTickets = Array.from(ticketsById.values()).some(
          (ticket) =>
            (ticket.orderId ?? ticket.id) === order.id ||
            ticket.orderNumber === order.orderNumber,
        );
        if (hasOrderTickets) continue;

        const ticketId = `served-order-${order.id}`;
        ticketsById.set(ticketId, {
          id: ticketId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          kitchenStatus: "SERVED",
          createdAt: order.createdAt,
          kitchenUpdatedAt: order.updatedAt,
          orderSource: order.orderSource ?? null,
          tableCode: order.tableCode ?? table?.tableCode ?? null,
          tableLabel: order.tableLabel ?? null,
          items: order.items.map((item) => ({
            id: item.id,
            menuItemId: item.menuItemId,
            name: item.name,
            quantity: item.quantity,
            kitchenStatus: "SERVED",
          })),
        });
      }
    }
    const tickets = Array.from(ticketsById.values());
    if (tableOrdersQuery.isSuccess && !hasOutstandingTableBalance) {
      return tickets.filter((ticket) => !ticketHasServedItems(ticket));
    }
    return tickets;
  }, [
    hasOutstandingTableBalance,
    kitchenTicketsQuery.data,
    outstandingOrders,
    servedTicketHistory,
    table?.tableCode,
    tableOrdersQuery.isSuccess,
    tableOrderIds,
    tableOrderNumbers,
  ]);
  const groupedKitchenOrders = useMemo(() => {
    const groups = new Map<
      string,
      { orderId: string; orderNumber: string; tickets: WaiterKitchenTicket[] }
    >();

    for (const ticket of tableKitchenTickets) {
      const key = ticket.orderId ?? ticket.id;
      const group = groups.get(key);
      if (group) {
        group.tickets.push(ticket);
      } else {
        groups.set(key, {
          orderId: key,
          orderNumber: ticket.orderNumber,
          tickets: [ticket],
        });
      }
    }

    return Array.from(groups.values())
      .map((group) => ({
        ...group,
        tickets: [...group.tickets].sort((left, right) => {
          return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
        }),
      }))
      .sort((left, right) => {
        const leftCreatedAt = left.tickets[0]?.createdAt ?? "";
        const rightCreatedAt = right.tickets[0]?.createdAt ?? "";
        return leftCreatedAt.localeCompare(rightCreatedAt);
      });
  }, [tableKitchenTickets]);
  const orderIsServed = (order: OrderView) => {
    const orderTickets = tableKitchenTickets.filter(
      (ticket) =>
        (ticket.orderId ?? ticket.id) === order.id ||
        ticket.orderNumber === order.orderNumber,
    );
    if (orderTickets.length > 0) {
      return orderTickets.every(
        (ticket) =>
          ticket.items.length > 0 &&
          ticket.items.every(
            (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED",
          ),
      );
    }
    return order.kitchenStatus === "SERVED" ||
      (order.id === orderId && resolvedKitchenStatus === "SERVED");
  };

  const servedOutstandingOrders = outstandingOrders.filter(orderIsServed);
  const servedOutstandingOrderCount = servedOutstandingOrders.length;
  const paymentOrders = outstandingOrders.filter((order) =>
    paymentOrderIds.includes(order.id),
  );
  const selectedServedOrders = servedOutstandingOrders.filter((order) =>
    paymentOrderIds.includes(order.id),
  );
  const selectedServedTotal = selectedServedOrders.reduce(
    (total, order) => total + orderBalanceDue(order),
    0,
  );
  const paymentTotal = paymentOrders.reduce(
    (total, order) => total + orderBalanceDue(order),
    0,
  );
  const paymentSubtotal = paymentOrders.reduce(
    (total, order) => total + order.subtotal,
    0,
  );
  const paymentTaxTotal = paymentOrders.reduce(
    (total, order) => total + order.taxTotal,
    0,
  );

  const openPaymentForOrder = (selectedOrderId: string) => {
    setPaymentOrderIds([selectedOrderId]);
    setPaymentError(null);
    setCashTendered("");
    setPaymentRef("");
    setShowServedOrderPicker(false);
    setShowPaymentModal(true);
  };

  const openServedOrderPayments = () => {
    if (servedOutstandingOrders.length === 0) return;
    setPaymentOrderIds([]);
    setPaymentError(null);
    setShowServedOrderPicker(true);
  };

  const togglePaymentOrder = (selectedOrderId: string) => {
    setPaymentOrderIds((current) =>
      current.includes(selectedOrderId)
        ? current.filter((orderId) => orderId !== selectedOrderId)
        : [...current, selectedOrderId],
    );
  };

  const continueWithSelectedOrders = () => {
    const selectedServedOrderIds = paymentOrderIds.filter((selectedOrderId) =>
      servedOutstandingOrders.some((order) => order.id === selectedOrderId),
    );
    if (selectedServedOrderIds.length === 0) return;
    setPaymentOrderIds(selectedServedOrderIds);
    setPaymentError(null);
    setCashTendered("");
    setPaymentRef("");
    setShowServedOrderPicker(false);
    setShowPaymentModal(true);
  };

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
        (tickets) =>
          tickets?.map((currentTicket) =>
            currentTicket.id === ticket.id ? ticket : currentTicket,
          ),
      );
      setSubmitError(null);
      await invalidateFloorQueries();
      const servedItem = ticket.items.find((item) => item.id === variables.itemId);
      onOrderSuccess?.(`${servedItem?.name ?? "Item"} served at Table ${table?.tableCode ?? ""}.`);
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

  const displayOrderNumber = existingOrder?.orderNumber ?? table?.orderNumber ?? null;
  const displayGrandTotal = existingOrder?.grandTotal ?? table?.grandTotal ?? 0;
  const displaySubtotal = existingOrder?.subtotal;
  const displayTaxTotal = existingOrder?.taxTotal;

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      const orders = paymentOrders;
      if (!table || orders.length === 0) {
        throw new Error("Select at least one unpaid order for payment.");
      }
      if (orders.some((order) => !orderIsServed(order))) {
        throw new Error("Every item in each selected order must be served before payment.");
      }
      const dueTotal = orders.reduce(
        (total, order) => total + orderBalanceDue(order),
        0,
      );
      if (paymentMode === "CASH" && Number(cashTendered) < dueTotal) {
        throw new Error("Cash tendered is less than the amount due.");
      }
      const trimmedRef = paymentRef.trim() || undefined;
      const settlements = [];
      for (const order of orders) {
        const due = orderBalanceDue(order);
        const signature = `pay:${order.id}:${paymentMode}:${due}:${trimmedRef ?? ""}`;
        const cached = payIdempotencyRef.current.get(order.id);
        const idempotency =
          cached?.signature === signature
            ? cached
            : {
                signature,
                key: buildIdempotencyKey(`waiter-pay-${table.tableCode}`),
              };
        payIdempotencyRef.current.set(order.id, idempotency);
        await recordPayment(
          order.id,
          paymentMode,
          idempotency.key,
          due,
          trimmedRef,
        );
        settlements.push({ orderId: order.id, orderNumber: order.orderNumber, amount: due });
      }
      return { settlements, amount: dueTotal };
    },
    onSuccess: async (settlement) => {
      const settledOrderIds = new Set(
        settlement.settlements.map((order) => order.orderId),
      );
      const settledOrderNumbers = new Set(
        settlement.settlements.map((order) => order.orderNumber),
      );
      for (const order of settlement.settlements) {
        payIdempotencyRef.current.delete(order.orderId);
      }
      setPaymentError(null);
      setShowPaymentModal(false);
      setShowServedOrderPicker(false);
      setPaymentOrderIds([]);
      setCashTendered("");
      setPaymentRef("");
      const settledLastOutstandingOrder = outstandingOrders.every(
        (order) => settledOrderIds.has(order.id),
      );
      if (table) {
        const normalizedTableCode = table.tableCode.trim().toLocaleLowerCase();
        setServedTicketHistory((current) =>
          current.filter((ticket) => {
            const belongsToPaidOrder = settledOrderIds.has(ticket.orderId ?? ticket.id) ||
              (ticket.orderNumber !== undefined && settledOrderNumbers.has(ticket.orderNumber));
            const ticketTableCode = (ticket.tableCode ?? ticket.tableNumber)
              ?.trim()
              .toLocaleLowerCase();
            return !belongsToPaidOrder &&
              (!settledLastOutstandingOrder || ticketTableCode !== normalizedTableCode);
          }),
        );
        queryClient.setQueryData<OrderView[]>(
          [...WAITER_TABLE_ORDERS_KEY, table.tableCode],
          (current) =>
            current?.map((order) =>
              settledOrderIds.has(order.id)
                ? {
                    ...order,
                    paymentStatus: "PAID",
                    paidAmount: order.grandTotal,
                    balanceDue: 0,
                  }
                : order,
            ),
        );
        queryClient.setQueriesData<WaiterKitchenTicket[]>(
          { queryKey: WAITER_KITCHEN_TICKETS_KEY },
          (current) =>
            current?.filter(
              (ticket) =>
                !settledOrderIds.has(ticket.orderId ?? ticket.id) &&
                (ticket.orderNumber === undefined || !settledOrderNumbers.has(ticket.orderNumber)),
            ),
        );
        if (settledLastOutstandingOrder) onVacateTable?.(table.tableCode);
      }
      await invalidateFloorQueries();
      const settledOrderDescription = settlement.settlements
        .map((order) => `#${order.orderNumber}`)
        .join(", ");
      onOrderSuccess?.(
        `Payment received (${formatInr(settlement.amount)}) via ${paymentMode} for order${settlement.settlements.length === 1 ? "" : "s"} ${settledOrderDescription}.`,
      );
      if (settledLastOutstandingOrder) onClose();
    },
    onError: (err) => {
      const message = extractWaiterApiErrorMessage(
        err,
        "Failed to record payment settlement.",
      );
      const status =
        typeof err === "object" && err !== null && "response" in err
          ? (err as { response?: { status?: number } }).response?.status
          : undefined;
      setPaymentError(
        status === 403 ||
          message.toLocaleLowerCase().includes("permission") ||
          message.toLocaleLowerCase().includes("not allowed")
          ? "The payment request was denied for this waiter account. The backend must authorize waiter payment recording."
          : message,
      );
      void invalidateFloorQueries();
    },
  });

  if (!table) {
    return null;
  }

  const hasCookingOrders = tableKitchenTickets.some(
    (ticket) => ticket.kitchenStatus === "QUEUED" || ticket.kitchenStatus === "PREPARING",
  );
  const hasReadyOrders = tableKitchenTickets.some(
    (ticket) => ticket.kitchenStatus === "READY",
  );
  const sheetFloorState = hasCookingOrders
    ? "COOKING"
    : hasReadyOrders
      ? "READY"
      : table.floorState;
  const stateMeta = FLOOR_STATE_META[sheetFloorState];
  const sourceMeta = getOrderSourceMeta(
    existingOrder?.orderSource ?? table.orderSource,
  );
  const isBusy =
    serveItemMutation.isPending ||
    serveAllMutation.isPending ||
    recordPaymentMutation.isPending;
  const isPaid =
    tableOrdersQuery.isSuccess &&
    tableOrders.length > 0 &&
    outstandingOrders.length === 0;
  const parsedCash = Number(cashTendered) || 0;
  const cashChange = Math.max(0, parsedCash - paymentTotal);
  const cashShort = Math.max(0, paymentTotal - parsedCash);
  const itemCount = existingLines.reduce((sum, line) => sum + line.quantity, 0);

  const shouldShowExistingLines =
    existingLines.length > 0 &&
    currentOrderTickets.length === 0 &&
    resolvedKitchenStatus !== "SERVED" &&
    (kitchenTicketsQuery.isSuccess || kitchenTicketsQuery.isError);
  const renderLineKitchenBadge = () => {
    switch (resolvedKitchenStatus) {
      case "QUEUED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-bold">
            Queued in Kitchen
          </span>
        );
      case "PREPARING":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FEF6E7] text-[#B56E18] border border-[#F3D9A4] text-[11px] font-bold">
            Cooking
          </span>
        );
      case "READY":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Ready
          </span>
        );
      case "SERVED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Served ✓
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-[#2B1F17]/45 backdrop-blur-xs transition-opacity"
      />

      {/* Slide-Over Table Drawer: Fixed Header + Scrollable Body + Fixed Footer */}
      <aside
        data-testid="waiter-order-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Order sheet for ${table.tableCode}`}
        className="fixed inset-x-0 bottom-0 sm:inset-y-0 sm:left-auto sm:right-0 z-50 w-full sm:max-w-lg h-[92dvh] sm:h-dvh rounded-t-3xl sm:rounded-none bg-[#FFFDF9] dark:bg-[#251D17] text-[#2B1F17] dark:text-[#F5EEE0] shadow-2xl border-t sm:border-t-0 sm:border-l border-[#E6DEC8] dark:border-[#43352A] flex flex-col overflow-hidden"
      >
        {/* Smartphone Drag Handle Pill */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-[#FAF3E6] dark:bg-[#2E241C] rounded-t-3xl shrink-0">
          <span className="w-10 h-1 rounded-full bg-[#D7CBB5] dark:bg-[#43352A]" />
        </div>

        {/* Fixed Drawer Header */}
        <header className="shrink-0 px-[16px] sm:px-5 py-3.5 sm:py-[16px] border-b border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-xl font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                {table.tableLabel && table.tableLabel !== table.tableCode
                  ? `${table.tableLabel} (${table.tableCode})`
                  : table.tableCode}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${stateMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
                {stateMeta.label}
              </span>
              {sourceMeta && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${sourceMeta.badgeClass}`}
                >
                  {sourceMeta.label}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#78695B] dark:text-[#BFAEA0] truncate">
              {table.tableLabel} •{" "}
              <span className="font-mono font-semibold tabular-nums">
                {occupiedChairs}/{chairs}
              </span>{" "}
              Seated
              {displayOrderNumber ? ` • #${displayOrderNumber}` : ""}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close table order sheet"
            className="p-2.5 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] dark:text-[#F5EEE0] hover:text-[#2B1F17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] transition shrink-0 cursor-pointer"
          >
            <X size={18} className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Middle Content ONLY */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-[16px] sm:p-5 space-y-5">
          {/* Active Customer Call Banner (when guest pressed Call Waiter) */}
          {activeCall && (
            <section
              aria-label="Active customer assistance call"
              className="p-3.5 rounded-2xl bg-[#FDF1F0] border border-[#F2C9C6] flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-[32px] h-[32px] rounded-xl bg-[#C53939] text-[#FFFDF9] flex items-center justify-center shrink-0">
                  <BellRing size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#C53939]">
                    Customer Call • {activeCall.timestamp}
                  </p>
                  <p className="text-xs text-[#2B1F17] font-semibold mt-0.5 break-words">
                    {activeCall.message}
                  </p>
                </div>
              </div>
              {onAttendCall && (
                <button
                  type="button"
                  onClick={() => onAttendCall(activeCall.id)}
                  className="px-3 py-1.5 rounded-xl bg-[#C53939] hover:bg-[#A62B2B] text-[#FFFDF9] text-xs font-bold shrink-0 cursor-pointer transition"
                >
                  Attend Call
                </button>
              )}
            </section>
          )}

          {/* Section A: Chair Occupancy & Setup (Synced Live with Floor Card Pips) */}
          <section
            aria-label="Chair occupancy and setup"
            data-testid="waiter-chair-setup"
            className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Chair Occupancy &amp; Setup
                </h3>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  Tap chairs to seat or clear guests
                </p>
              </div>

              <div className="flex items-center gap-1.5 bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] rounded-xl px-2 py-1 shrink-0">
                <button
                  type="button"
                  data-testid="waiter-chairs-dec-btn"
                  aria-label="Decrease chair capacity"
                  onClick={() => onAdjustChairs?.(table.tableCode, -1)}
                  disabled={chairs <= 2}
                  className="w-[26px] h-[26px] rounded-lg hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C] text-[#2B1F17] dark:text-[#F5EEE0] font-bold text-sm flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Minus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                </button>
                <span
                  data-testid="waiter-chairs-count-label"
                  className="text-xs font-bold px-1.5 text-[#2B1F17] dark:text-[#F5EEE0] font-mono tabular-nums"
                >
                  {chairs} Chairs
                </span>
                <button
                  type="button"
                  data-testid="waiter-chairs-inc-btn"
                  aria-label="Increase chair capacity"
                  onClick={() => onAdjustChairs?.(table.tableCode, 1)}
                  disabled={chairs >= 12}
                  className="w-[26px] h-[26px] rounded-lg hover:bg-[#FAF3E6] dark:hover:bg-[#2E241C] text-[#2B1F17] dark:text-[#F5EEE0] font-bold text-sm flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {Array.from({ length: chairs }, (_, idx) => {
                const isSeated = seatedChairIndexes.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`waiter-chair-btn-${idx + 1}`}
                    aria-pressed={isSeated}
                    onClick={() => onToggleChairSeat?.(table.tableCode, idx)}
                    className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      isSeated
                        ? "bg-[#8A5634] border-[#8A5634] text-[#FFFDF9]"
                        : "bg-[#FFFDF9] dark:bg-[#251D17] border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0] hover:border-[#8A5634]"
                    }`}
                  >
                    <span>Chair {idx + 1}</span>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wide ${
                        isSeated ? "opacity-90" : "text-[#78695B] dark:text-[#BFAEA0]"
                      }`}
                    >
                      {isSeated ? "Seated" : "Open"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section B: Active Order & Kitchen Pipeline */}
          <section aria-label="Current table order" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Active Order &amp; Kitchen Pipeline
                </h3>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  Strict RBAC: Waiter can only transition{" "}
                  <strong>READY &rarr; SERVED</strong>.
                </p>
              </div>

              {canEditOrder && onOpenFullMenu && (
                <button
                  type="button"
                  data-testid="waiter-drawer-add-items-btn"
                  onClick={() => onOpenFullMenu(table.tableCode)}
                  className="px-3 py-2 rounded-xl bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9] text-xs font-bold transition inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus size={14} className="w-[14px] h-[14px]" aria-hidden="true" />
                  <span>Add Items</span>
                </button>
              )}
            </div>

            {isOccupied &&
            (orderDetailQuery.isPending || tableOrdersQuery.isPending) &&
            existingLines.length === 0 &&
            groupedKitchenOrders.length === 0 ? (
              <div className="flex flex-col gap-2 animate-pulse" role="status">
                <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
                <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
              </div>
            ) : isOccupied &&
              orderDetailQuery.isError &&
              tableOrdersQuery.isError &&
              existingLines.length === 0 &&
              groupedKitchenOrders.length === 0 ? (
              <p className="text-xs font-semibold text-[#C53939]">
                {extractWaiterApiErrorMessage(
                  orderDetailQuery.error,
                  "Unable to load existing order items.",
                )}
              </p>
            ) : groupedKitchenOrders.length > 0 ? (
              <div className="space-y-2">
                {groupedKitchenOrders.map((group) => {
                  const groupOrder = outstandingOrders.find(
                    (order) =>
                      order.id === group.orderId ||
                      order.orderNumber === group.orderNumber,
                  );
                  const groupOrderIsServed = Boolean(
                    groupOrder && orderIsServed(groupOrder),
                  );
                  const unservedItems = group.tickets.flatMap((ticket) =>
                    ticket.items
                      .filter((item) => (item.kitchenStatus ?? ticket.kitchenStatus) !== "SERVED")
                      .map((item) => ({ ticket, item })),
                  );
                  const allUnservedItemsReady = unservedItems.length > 0 && unservedItems.every(
                    ({ ticket, item }) => Boolean(item.id) && (item.kitchenStatus ?? ticket.kitchenStatus) === "READY",
                  );
                  return (
                    <section key={group.orderId} data-testid={`waiter-kitchen-order-${group.orderId}`} className="space-y-2 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] p-3 dark:border-[#43352A] dark:bg-[#2E241C]">
                      <header className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">Order #{group.orderNumber}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          {groupOrder && (
                            <button
                              type="button"
                              data-testid={`waiter-order-payment-btn-${groupOrder.id}`}
                              disabled={!groupOrderIsServed || isBusy}
                              onClick={() => openPaymentForOrder(groupOrder.id)}
                              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[10px] font-extrabold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                groupOrderIsServed
                                  ? "bg-[#2A7B46] text-[#FFFDF9] hover:bg-[#23663A]"
                                  : "border border-[#D7CBB5] bg-[#E6DEC8] text-[#78695B] dark:border-[#43352A] dark:bg-[#382A20] dark:text-[#9E8E7E]"
                              }`}
                            >
                              <Wallet size={14} aria-hidden="true" />
                              {groupOrderIsServed
                                ? `Pay ${formatInr(orderBalanceDue(groupOrder))}`
                                : "Pay after served"}
                            </button>
                          )}
                          {allUnservedItemsReady && (
                            <button type="button" data-testid={`waiter-serve-all-${group.orderId}`} disabled={isBusy} onClick={() => serveAllMutation.mutate({
                              orderNumber: group.orderNumber,
                              items: unservedItems.map(({ ticket, item }) => ({ ticketId: ticket.id, itemId: item.id! })),
                            })} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#2A7B46] px-3 py-1.5 text-[10px] font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:opacity-60">
                              <CheckCheck size={14} aria-hidden="true" />
                              {serveAllMutation.isPending && serveAllMutation.variables?.orderNumber === group.orderNumber ? "Serving all..." : "Serve All"}
                            </button>
                          )}
                        </div>
                      </header>
                      <div className="space-y-2">
                        {group.tickets.map((ticket) => (
                          <section key={ticket.id} data-testid={`waiter-kitchen-ticket-${ticket.id}`} className="space-y-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9]/75 p-2.5 dark:border-[#43352A] dark:bg-[#251D17]/60">
                            <header className="flex items-center justify-between gap-2">
                              <span className={"rounded-lg border px-2 py-0.5 text-[10px] font-bold " + kitchenStatusClassName(ticket.kitchenStatus)}>{kitchenStatusLabel(ticket.kitchenStatus)}</span>
                            </header>
                            <ul className="space-y-1.5">
                              {ticket.items.map((item, index) => {
                                const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
                                const isServingItem = serveItemMutation.isPending && serveItemMutation.variables?.ticketId === ticket.id && serveItemMutation.variables?.itemId === item.id;
                                return (
                                  <li key={item.id ?? ticket.id + "-item-" + index} className="flex items-center justify-between gap-2 text-xs">
                                    <span className={`min-w-0 font-extrabold ${itemStatus === "SERVED" ? "text-[#78695B] dark:text-[#BFAEA0]" : "text-[#2B1F17] dark:text-[#F5EEE0]"}`}>{item.quantity}× {item.name}</span>
                                    <span className="flex shrink-0 items-center gap-2">
                                      <span className="text-[10px] font-semibold text-[#78695B] dark:text-[#BFAEA0]">{kitchenStatusLabel(itemStatus)}</span>
                                      {itemStatus === "READY" && item.id && !allUnservedItemsReady && (
                                        <button type="button" data-testid={"waiter-serve-item-" + item.id} disabled={isBusy} onClick={() => serveItemMutation.mutate({ ticketId: ticket.id, itemId: item.id! })} className="rounded-lg bg-[#2A7B46] px-2.5 py-1 text-[10px] font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:opacity-60">{isServingItem ? "Serving..." : "Serve"}</button>
                                      )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          </section>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : shouldShowExistingLines ? (
              <ul className="space-y-2">
                {existingLines.map((line) => (
                  <li
                    key={line.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] p-3 dark:border-[#43352A] dark:bg-[#2E241C]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                        <span className="shrink-0 font-mono">{line.quantity}×</span>
                        <span className="truncate">{line.name}</span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-[#78695B] dark:text-[#BFAEA0] tabular-nums">
                        {formatInr(line.lineTotal)}
                      </p>
                    </div>
                    <div className="shrink-0">{renderLineKitchenBadge()}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-1.5 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] p-6 text-center dark:border-[#43352A] dark:bg-[#2E241C]">
                <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                  {isOccupied ? "No kitchen tickets available" : "No dishes ordered yet"}
                </p>
                <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
                  {isOccupied
                    ? "Kitchen tickets will appear here when the server returns them."
                    : "Tap “+ Add Items” to open the menu and send a KOT to the kitchen."}
                </p>
              </div>
            )}
            {/* Dark Espresso KOT Summary Box */}
            <div className="p-[16px] bg-[#2B1F17] text-[#FFFDF9] flex flex-wrap items-center justify-between gap-3 rounded-2xl">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-[#D7CBB5]">
                    {isOccupied
                      ? `${displayOrderNumber ? `#${displayOrderNumber}` : "Active KOT"} • ${itemCount} item(s)`
                      : "No Active KOT"}
                  </span>
                  {isOccupied && resolvedPaymentStatus && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        isPaid
                          ? "bg-[#EEF7F0] text-[#2A7B46]"
                          : "bg-[#FEF6E7] text-[#B56E18]"
                      }`}
                    >
                      {resolvedPaymentStatus}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                  <span className="text-xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
                    {formatInr(isOccupied ? displayGrandTotal : 0)}
                  </span>
                  {isOccupied &&
                    displaySubtotal !== undefined &&
                    displayTaxTotal !== undefined && (
                      <span className="text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                        (Sub {formatInr(displaySubtotal)} + Tax{" "}
                        {formatInr(displayTaxTotal)})
                      </span>
                    )}
                </div>
              </div>

              <div
                data-testid="waiter-order-delivery-state"
                aria-live="polite"
                className="px-[16px] py-2.5 rounded-xl bg-[#4A3B31] text-[#D7CBB5] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
              >
                <CheckCheck
                  size={16}
                  className="w-[16px] h-[16px]"
                  aria-hidden="true"
                />
                <span>
                  {servedOutstandingOrderCount > 0
                    ? `${servedOutstandingOrderCount} order(s) ready for payment`
                    : currentOrderTickets.length > 0
                      ? `${currentOrderTickets.length} kitchen order update(s) active`
                      : "Kitchen status syncing"}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Fixed Drawer Footer */}
        <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-[16px] sm:px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-2">
          {submitError && (
            <p
              role="alert"
              data-testid="waiter-order-error"
              className="rounded-xl bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-2 text-xs font-semibold text-[#C53939]"
            >
              {submitError}
            </p>
          )}

          {isOccupied ? (
            <>
              <p
                className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                  isPaid || servedOutstandingOrderCount > 0
                    ? "text-[#2A7B46]"
                    : "text-[#B56E18]"
                }`}
              >
                <Info
                  size={14}
                  className="w-[14px] h-[14px] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {isPaid
                    ? "Order payment settled."
                    : tableOrdersQuery.isError
                      ? "Could not load all open orders."
                      : servedOutstandingOrderCount > 0
                        ? `${servedOutstandingOrderCount} order(s) are fully served. Use the payment option below to choose one or more orders.`
                        : "Payment is available for an order after every item in that order is served."}
                </span>
                {tableOrdersQuery.isError && (
                  <button
                    type="button"
                    onClick={() => void tableOrdersQuery.refetch()}
                    className="underline underline-offset-2"
                  >
                    Retry
                  </button>
                )}
              </p>
              <button
                type="button"
                data-testid="waiter-bottom-order-payment-btn"
                disabled={
                  !tableOrdersQuery.isSuccess ||
                  servedOutstandingOrderCount === 0 ||
                  isBusy
                }
                onClick={openServedOrderPayments}
                className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-extrabold transition sm:text-sm ${
                  servedOutstandingOrderCount > 0 && !isBusy
                    ? "bg-[#2A7B46] text-[#FFFDF9] shadow-sm hover:bg-[#23663A]"
                    : "cursor-not-allowed border border-[#D7CBB5] bg-[#E6DEC8] text-[#78695B] dark:border-[#43352A] dark:bg-[#382A20] dark:text-[#9E8E7E]"
                }`}
              >
                <Wallet size={16} aria-hidden="true" />
                {servedOutstandingOrderCount > 0
                  ? `Choose Order Payment (${servedOutstandingOrderCount} served)`
                  : "Payment available after an order is served"}
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              {occupiedChairs > 0 && onVacateTable && (
                <button
                  type="button"
                  data-testid="waiter-vacate-table-btn"
                  onClick={() => onVacateTable(table.tableCode)}
                  className="py-3 px-[16px] rounded-xl bg-[#FFFDF9] hover:bg-[#F5ECE4] dark:bg-[#251D17] text-[#78695B] hover:text-[#2B1F17] border border-[#E6DEC8] dark:border-[#43352A] font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                >
                  Vacate
                </button>
              )}

              <Button
                type="button"
                variant="primary"
                fullWidth
                data-testid="waiter-take-order-btn"
                onClick={() => onOpenFullMenu?.(table.tableCode)}
                leftIcon={
                  <UtensilsCrossed
                    size={16}
                    className="w-[16px] h-[16px]"
                    aria-hidden="true"
                  />
                }
                className="!min-h-[46px] !rounded-xl !bg-[#8A5634] hover:!bg-[#734527] !border-[#8A5634] !text-[#FFFDF9] !text-sm !font-extrabold"
              >
                Take Table Order
              </Button>
            </div>
          )}
        </footer>
      </aside>

      {showServedOrderPicker && servedOutstandingOrders.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose orders for payment"
          data-testid="waiter-served-order-picker"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1F17]/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E6DEC8] bg-[#FFFDF9] shadow-2xl dark:border-[#43352A] dark:bg-[#251D17]">
            <header className="flex items-center justify-between gap-3 border-b border-[#E6DEC8] bg-[#FAF3E6] px-5 py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
              <div>
                <h3 className="text-lg font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Choose Served Orders
                </h3>
                <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                  Select one or more fully served orders. Their amounts will be combined.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowServedOrderPicker(false);
                  setPaymentOrderIds([]);
                }}
                aria-label="Close served order payment choices"
                className="rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] p-2 text-[#78695B] hover:text-[#2B1F17] dark:border-[#43352A] dark:bg-[#251D17] dark:text-[#F5EEE0]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <div className="space-y-2 p-4">
              {servedOutstandingOrders.map((order) => (
                <label
                  key={order.id}
                  data-testid={`waiter-select-payment-order-${order.id}`}
                  className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E6DEC8] bg-[#FAF3E6] px-4 py-3 text-left transition hover:border-[#8A5634] hover:bg-[#F5ECE4] dark:border-[#43352A] dark:bg-[#2E241C] dark:hover:bg-[#382A20]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={paymentOrderIds.includes(order.id)}
                      onChange={() => togglePaymentOrder(order.id)}
                      aria-label={`Select order #${order.orderNumber}`}
                      className="h-4 w-4 shrink-0 accent-[#2A7B46]"
                    />
                    <span className="truncate text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                      Order #{order.orderNumber}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-sm font-bold text-[#2A7B46]">
                    {formatInr(orderBalanceDue(order))}
                  </span>
                </label>
              ))}
            </div>
            <footer className="flex items-center justify-between gap-3 border-t border-[#E6DEC8] bg-[#FAF3E6] px-4 py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
              <p className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0]">
                Selected total <span className="ml-1 font-mono text-sm text-[#2A7B46]">{formatInr(selectedServedTotal)}</span>
              </p>
              <button
                type="button"
                data-testid="waiter-continue-selected-payment-orders"
                disabled={selectedServedOrders.length === 0}
                onClick={continueWithSelectedOrders}
                className="min-h-11 shrink-0 rounded-xl bg-[#2A7B46] px-4 py-2 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue ({selectedServedOrders.length})
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* Payment Settlement Modal (Enabled ONLY after SERVED) */}
      {showPaymentModal && paymentOrders.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment settlement"
          data-testid="waiter-payment-modal"
          className="fixed inset-0 z-50 bg-[#2B1F17]/55 backdrop-blur-xs flex items-center justify-center p-[16px]"
        >
          <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#E6DEC8] bg-[#FFFDF9] shadow-2xl dark:border-[#43352A] dark:bg-[#251D17]">
            {/* Modal Header */}
            <header className="shrink-0 px-5 py-[16px] bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  Payment Settlement
                </h3>
                <p className="text-xs text-[#78695B] dark:text-[#BFAEA0] truncate">
                  {table.tableCode} •{" "}
                  {paymentOrders.length === 1
                    ? `#${paymentOrders[0].orderNumber}`
                    : `${paymentOrders.length} orders selected`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPaymentModal(false);
                  setPaymentOrderIds([]);
                }}
                aria-label="Close payment settlement modal"
                className="p-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] hover:text-[#2B1F17] cursor-pointer"
              >
                <X size={16} className="w-[16px] h-[16px]" aria-hidden="true" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="space-y-[16px] p-5">
              <p className="text-xs font-semibold text-[#78695B] dark:text-[#BFAEA0]">
                {paymentOrders.length === 1
                  ? `This payment settles only order #${paymentOrders[0].orderNumber}.`
                  : `This payment settles only the ${paymentOrders.length} selected orders: ${paymentOrders.map((order) => `#${order.orderNumber}`).join(", ")}.`}
              </p>

              {/* Total Payable Hero Box */}
              <div className="p-[16px] rounded-2xl bg-[#2B1F17] text-[#FFFDF9] flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-[#D7CBB5]">Total Payable</span>
                  <div className="text-2xl font-extrabold font-mono text-[#FEF6E7] tabular-nums">
                    {formatInr(paymentTotal)}
                  </div>
                </div>
                {outstandingOrders.length > 0 && (
                  <div className="text-right text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                    <p>Sub {formatInr(paymentSubtotal)}</p>
                    <p>Tax {formatInr(paymentTaxTotal)}</p>
                  </div>
                )}
              </div>

              {/* Payment Mode Switcher */}
              <div>
                <p className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] mb-2">
                  Select Payment Method
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "UPI", label: "UPI / QR", Icon: Smartphone },
                      { id: "CASH", label: "Cash", Icon: Banknote },
                      { id: "CARD", label: "Card", Icon: CreditCard },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = paymentMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`waiter-pay-mode-${id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setPaymentMode(id);
                          setPaymentError(null);
                        }}
                        className={`py-3 rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                          active
                            ? "border-2 border-[#8A5634] bg-[#F5ECE4] dark:bg-[#382A20] text-[#8A5634] dark:text-[#F5EEE0]"
                            : "border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] text-[#2B1F17] dark:text-[#E6D8C8]"
                        }`}
                      >
                        <Icon
                          size={18}
                          className="w-[18px] h-[18px]"
                          aria-hidden="true"
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mode-Specific Panel */}
              {paymentMode === "UPI" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
                  <div className="w-[96px] h-[96px] mx-auto bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] flex flex-col items-center justify-center gap-1 text-[#8A5634]">
                    <QrCode size={42} className="w-[42px] h-[42px]" aria-hidden="true" />
                    <span className="text-[10px] font-mono font-bold">
                    {formatInr(paymentTotal)}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                    Show QR to customer for {formatInr(paymentTotal)}
                  </p>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="UTR / Reference # (optional)"
                    aria-label="UPI reference number"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                  />
                </div>
              )}

              {paymentMode === "CASH" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-3">
                  <div>
                    <label
                      htmlFor="waiter-cash-tendered"
                      className="text-xs font-bold text-[#78695B] dark:text-[#BFAEA0] block mb-1"
                    >
                      Cash Tendered (₹)
                    </label>
                    <input
                      id="waiter-cash-tendered"
                      type="number"
                      min="0"
                      step="1"
                      value={cashTendered}
                      onChange={(e) => setCashTendered(e.target.value)}
                    placeholder={String(Math.ceil(paymentTotal))}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-sm font-mono font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                    { label: "Exact", val: paymentTotal },
                      { label: "₹500", val: 500 },
                      { label: "₹1,000", val: 1000 },
                      { label: "₹2,000", val: 2000 },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setCashTendered(String(chip.val))}
                        className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-mono font-bold hover:bg-[#F5ECE4] cursor-pointer"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold">
                    <span className="text-[#78695B] dark:text-[#BFAEA0]">
                      {cashTendered && cashShort > 0
                        ? "Remaining Due:"
                        : "Change to return:"}
                    </span>
                    <span
                      className={`text-sm font-mono font-extrabold tabular-nums ${
                        cashTendered && cashShort > 0
                          ? "text-[#C53939]"
                          : "text-[#2A7B46]"
                      }`}
                    >
                      {formatInr(cashTendered && cashShort > 0 ? cashShort : cashChange)}
                    </span>
                  </div>
                </div>
              )}

              {paymentMode === "CARD" && (
                <div className="p-3.5 rounded-2xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] space-y-2.5 text-center">
                  <CreditCard
                    size={28}
                    className="w-[28px] h-[28px] mx-auto text-[#8A5634]"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-bold text-[#2B1F17] dark:text-[#F5EEE0]">
                    Swipe / Tap on POS EDC Terminal
                  </p>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="Approval / Auth Code (optional)"
                    aria-label="Card authorization code"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] text-xs font-mono text-[#2B1F17] dark:text-[#F5EEE0] focus:border-[#8A5634] focus:outline-none"
                  />
                </div>
              )}

              </div>
            </div>

            <footer className="shrink-0 space-y-3 border-t border-[#E6DEC8] bg-[#FAF3E6] px-5 py-4 dark:border-[#43352A] dark:bg-[#2E241C]">
              {paymentError && (
                <p
                  role="alert"
                  data-testid="waiter-payment-error"
                  className="rounded-xl bg-[#FDF1F0] border border-[#F2C9C6] px-3 py-2 text-xs font-semibold text-[#C53939]"
                >
                  {paymentError}
                </p>
              )}

              <Button
                type="button"
                variant="primary"
                fullWidth
                data-testid="waiter-confirm-payment-btn"
                disabled={
                  recordPaymentMutation.isPending ||
                  paymentOrders.length === 0 ||
                  paymentOrders.some((order) => !orderIsServed(order))
                }
                isLoading={recordPaymentMutation.isPending}
                onClick={() => recordPaymentMutation.mutate()}
                leftIcon={
                  <Check
                    size={16}
                    className="w-[16px] h-[16px]"
                    aria-hidden="true"
                  />
                }
                className="!min-h-[48px] !rounded-2xl !bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46] !text-[#FFFDF9] !text-sm !font-extrabold"
              >
                {recordPaymentMutation.isPending
                  ? "Recording Settlement..."
                  : `Confirm ${paymentOrders.length === 1 ? "Order" : `${paymentOrders.length} Orders`} Payment (${formatInr(paymentTotal)})`}
              </Button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

export default WaiterOrderSheet;

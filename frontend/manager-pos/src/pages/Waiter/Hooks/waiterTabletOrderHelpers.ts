import type { OrderView } from "../../Table_Management/Types/Orders";
import type { BackendKitchenStatus } from "../../Table_Management/Types/Orders";
import type { WaiterKitchenTicket } from "../Types/waiterTablet.types";

export function orderBalanceDue(order: OrderView): number {
  const due =
    order.balanceDue ??
    Math.max(0, Number((order.grandTotal - (order.paidAmount ?? 0)).toFixed(2)));
  return Math.round(due * 100) / 100;
}

export function buildIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ticketHasServedItems(ticket: WaiterKitchenTicket): boolean {
  return ticket.items.some(
    (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED",
  );
}

export function buildTableKitchenTickets(params: {
  tableCode?: string;
  servedTicketHistory: WaiterKitchenTicket[];
  kitchenTickets: WaiterKitchenTicket[];
  outstandingOrders: OrderView[];
  tableOrdersSuccess: boolean;
  tableOrderIds: Set<string>;
  tableOrderNumbers: Set<string>;
  hasOutstandingTableBalance: boolean;
}): WaiterKitchenTicket[] {
  const {
    tableCode,
    servedTicketHistory,
    kitchenTickets,
    outstandingOrders,
    tableOrdersSuccess,
    tableOrderIds,
    tableOrderNumbers,
    hasOutstandingTableBalance,
  } = params;

  const belongsToOutstandingOrder = (ticket: WaiterKitchenTicket) => {
    const ticketOrderId = ticket.orderId ?? ticket.id;
    return (
      tableOrderIds.has(ticketOrderId) ||
      tableOrderNumbers.has(ticket.orderNumber.trim().toLocaleLowerCase())
    );
  };

  const isForTable = (ticket: WaiterKitchenTicket) => {
    const ticketOrderId = ticket.orderId ?? ticket.id;
    const normalized = tableCode?.trim().toLocaleLowerCase();
    const ticketCode = (ticket.chairCode ?? ticket.tableCode)
      ?.trim()
      .toLocaleLowerCase();
    return (
      Boolean(normalized && ticketCode === normalized) ||
      Boolean(normalized && ticket.tableNumber?.trim().toLocaleLowerCase() === normalized) ||
      tableOrderIds.has(ticketOrderId) ||
      tableOrderNumbers.has(ticket.orderNumber.trim().toLocaleLowerCase())
    );
  };

  const ticketsById = new Map<string, WaiterKitchenTicket>();
  for (const ticket of servedTicketHistory) {
    if (
      isForTable(ticket) &&
      ticketHasServedItems(ticket) &&
      (!tableOrdersSuccess || belongsToOutstandingOrder(ticket))
    ) {
      ticketsById.set(ticket.id, ticket);
    }
  }
  for (const ticket of kitchenTickets) {
    if (
      isForTable(ticket) &&
      (!tableOrdersSuccess || belongsToOutstandingOrder(ticket))
    ) {
      ticketsById.set(ticket.id, ticket);
    }
  }
  if (tableOrdersSuccess) {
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
        chairCode: order.chairCode ?? tableCode ?? null,
        tableCode: order.chairCode ?? order.tableCode ?? tableCode ?? null,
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
  if (tableOrdersSuccess && !hasOutstandingTableBalance) {
    return tickets.filter((ticket) => !ticketHasServedItems(ticket));
  }
  return tickets;
}

export function groupKitchenTicketsByOrder(tickets: WaiterKitchenTicket[]) {
  const groups = new Map<
    string,
    { orderId: string; orderNumber: string; tickets: WaiterKitchenTicket[] }
  >();
  for (const ticket of tickets) {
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
      tickets: [...group.tickets].sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) ||
          left.id.localeCompare(right.id),
      ),
    }))
    .sort((left, right) =>
      (left.tickets[0]?.createdAt ?? "").localeCompare(
        right.tickets[0]?.createdAt ?? "",
      ),
    );
}

export function isOrderServed(params: {
  order: OrderView;
  tableKitchenTickets: WaiterKitchenTicket[];
  currentOrderId: string | null;
  resolvedKitchenStatus: BackendKitchenStatus | null;
}): boolean {
  const { order, tableKitchenTickets, currentOrderId, resolvedKitchenStatus } = params;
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
  return (
    order.kitchenStatus === "SERVED" ||
    (order.id === currentOrderId && resolvedKitchenStatus === "SERVED")
  );
}

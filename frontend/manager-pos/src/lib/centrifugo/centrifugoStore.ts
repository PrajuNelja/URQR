import { create } from "zustand";

export interface OrderCreatedEvent {
  orderId: string;
  orderNumber?: string;
  tableNumber?: string | number;
  chairCode?: string;
  cancelledBy?: string;
  itemsCount?: number;
  totalAmount: number;
  createdAt?: string;
  status?: string;
  kitchenStatus?: string;
  eventType?: string;
  paymentMethod?: string;
  reason?: string;
}

export type CentrifugoStatus = "connected" | "connecting" | "disconnected";

export interface CentrifugoState {
  status: CentrifugoStatus;
  orders: OrderCreatedEvent[];
  lastOrder: OrderCreatedEvent | null;
  lastOrderPaid: OrderCreatedEvent | null;
  lastOrderStatusChange: OrderCreatedEvent | null;
  unreadCount: number;
  setStatus: (status: CentrifugoStatus) => void;
  handleOrderCreated: (order: OrderCreatedEvent) => void;
  markAllRead: () => void;
  clearOrders: () => void;
}

const MAX_STORED_ORDERS = 100;

export const useCentrifugoStore = create<CentrifugoState>((set) => ({
  status: "disconnected",
  orders: [],
  lastOrder: null,
  lastOrderPaid: null,
  lastOrderStatusChange: null,
  unreadCount: 0,

  setStatus: (status) =>
    set((state) => (state.status === status ? state : { status })),

  handleOrderCreated: (order) =>
    set((state) => ({
      orders: [order, ...state.orders].slice(0, MAX_STORED_ORDERS),
      lastOrder: order,
      lastOrderPaid:
        order.eventType === "order.paid" ||
        order.eventType === "payment.recorded"
          ? order
          : state.lastOrderPaid,
      lastOrderStatusChange:
        order.eventType === "order.status_changed"
          ? order
          : state.lastOrderStatusChange,
      unreadCount: state.unreadCount + 1,
    })),

  markAllRead: () => set({ unreadCount: 0 }),

  clearOrders: () =>
    set({
      orders: [],
      lastOrder: null,
      lastOrderPaid: null,
      lastOrderStatusChange: null,
      unreadCount: 0,
    }),
}));

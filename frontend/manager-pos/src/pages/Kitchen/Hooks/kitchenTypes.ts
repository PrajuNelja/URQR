import type {
  KitchenOrderItem,
  KitchenOrderTicket,
  KitchenStation,
  KitchenStatus,
} from "@urqr/types";

export {
  DEFAULT_KITCHEN_STATIONS,
  KitchenOrderItemSchema,
  KitchenOrderTicketSchema,
  KitchenStationSchema,
  KitchenStatusSchema,
  UpdateKitchenStatusSchema,
} from "@urqr/types";

export type {
  KitchenOrderItem,
  KitchenOrderTicket,
  KitchenStation,
  KitchenStatus,
  UpdateKitchenStatus,
} from "@urqr/types";

export const KITCHEN_STATION_OPTIONS: ReadonlyArray<{
  value: KitchenStation;
  label: string;
}> = [
  { value: "ALL", label: "All Stations" },
  { value: "HOT_KITCHEN", label: "Hot Kitchen" },
  { value: "GRILL", label: "Grill" },
  { value: "BEVERAGES", label: "Beverages" },
  { value: "DESSERTS", label: "Desserts" },
];

// UI-only types (not duplicated from @urqr/types)
export type KitchenTimerSeverity = "green" | "amber" | "red";

export type KitchenMidPrepCancelStage = "mid_prep" | "after_prep";

export interface KitchenDisplayItem extends KitchenOrderItem {
  uiKey?: string;
  addons?: string[] | null;
  station?: string | null;
}

export interface KitchenDisplayTicket
  extends Omit<KitchenOrderTicket, "items"> {
  items: KitchenDisplayItem[];
  /** Client-side start time for the temporary parcel Ready lane display. */
  parcelReadySince?: number;
  parcelPickupHoldItemIds?: string[];
  orderSource?: string | null;
  customerName?: string | null;
  waiterName?: string | null;
  urgent?: boolean;
  cancelledMidPrep?: KitchenMidPrepCancelStage;
  cancelReason?: string;
  cancelledAt?: string;
}

export interface KitchenCancelledAlert {
  orderId: string;
  orderNumber: string;
  reason?: string;
  cancelledAt: string;
  eventId?: string;
}

export interface KitchenToastState {
  id: number;
  message: string;
  canUndo?: boolean;
}

export interface KitchenRealtimeTicketEvent {
  eventId?: string;
  hotelId?: string;
  eventType:
    | "order.created"
    | "order.paid"
    | "order.status_changed"
    | "order.kitchen_status_changed"
    | "kitchen.order_created"
    | "kitchen.order_cancelled"
    | "kitchen.status_changed";
  orderId: string;
  orderNumber?: string;
  kitchenStatus?: KitchenStatus;
  status?: string;
  reason?: string;
  kitchenUpdatedAt?: string;
  createdAt?: string;
  ticket?: KitchenDisplayTicket;
}

export const NEXT_KITCHEN_STATUS: Record<
  KitchenStatus,
  KitchenStatus | null
> = {
  QUEUED: "PREPARING",
  PREPARING: "READY",
  READY: "SERVED",
  SERVED: null,
};

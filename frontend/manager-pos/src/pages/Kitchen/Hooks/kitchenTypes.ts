export type KitchenStatus = "QUEUED" | "PREPARING" | "READY" | "SERVED";

export type KitchenTimerSeverity = "green" | "amber" | "red";

export interface KitchenTicketItem {
  id: string;
  name: string;
  quantity: number;
  notes?: string;
}

export interface KitchenOrderTicket {
  id: string;
  orderNumber: string;
  tableLabel?: string;
  kitchenStatus: KitchenStatus;
  items: KitchenTicketItem[];
  notes?: string;
  createdAt: string;
  kitchenUpdatedAt: string;
  urgent?: boolean;
}

export interface KitchenCancelledAlert {
  orderId: string;
  orderNumber: string;
  reason?: string;
  cancelledAt: string;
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

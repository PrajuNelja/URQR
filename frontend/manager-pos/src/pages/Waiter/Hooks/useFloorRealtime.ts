import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useNotification } from "../../../components/Notification/useNotification";
import { useAuthStore } from "../../../lib/authStore";
import type { OrderCreatedEvent } from "../../../lib/centrifugo/centrifugoStore";
import { useCentrifugo } from "../../Table_Management/Hooks/useCentrifugo";

export function getFloorRealtimeQueryKeys(tenantId: string | null) {
  const tenantKey = tenantId ?? "anonymous";
  return {
    tablesLive: ["tables", "live", tenantKey] as const,
    kitchenOrders: ["kitchen", "orders", tenantKey] as const,
    ordersList: ["orders", "list", tenantKey] as const,
    ordersDetail: ["orders", "detail", tenantKey] as const,
  };
}

const FLOOR_EVENTS = new Set([
  "order.created",
  "order.status_changed",
  "kitchen.status_changed",
  "kitchen.order_created",
  "kitchen.order_cancelled",
  "order.kitchen_status_changed",
  "order.paid",
]);

/** Keeps waiter and manager floor data fresh across orders/catalog changes and reconnects. */
export function useFloorRealtime(enabled = true) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const notification = useNotification();
  const hasConnectedRef = useRef(false);
  const missedConnectionRef = useRef(false);

  const invalidateFloorQueries = useCallback(async () => {
    const keys = getFloorRealtimeQueryKeys(tenantId);
    await Promise.all(
      Object.values(keys).map((queryKey) =>
        queryClient.invalidateQueries({ queryKey, refetchType: "active" }),
      ),
    );
  }, [queryClient, tenantId]);

  const handleOrder = useCallback(
    (event: OrderCreatedEvent) => {
      const eventType = event.eventType?.toLowerCase();
      if (!eventType || !FLOOR_EVENTS.has(eventType)) return;

      void invalidateFloorQueries();

      const isReadyTransition =
        (eventType === "kitchen.status_changed" ||
          eventType === "order.kitchen_status_changed") &&
        event.kitchenStatus?.trim().toUpperCase() === "READY";
      if (isReadyTransition) {
        notification.info(
          `Order #${event.orderNumber || event.orderId} is ready to serve.`,
        );
      }
    },
    [invalidateFloorQueries, notification],
  );

  const realtime = useCentrifugo({ enabled, onOrder: handleOrder });

  useEffect(() => {
    if (realtime.status === "connected") {
      if (hasConnectedRef.current && missedConnectionRef.current) {
        missedConnectionRef.current = false;
        void invalidateFloorQueries();
      }
      hasConnectedRef.current = true;
      return;
    }

    if (hasConnectedRef.current) {
      missedConnectionRef.current = true;
    }
  }, [invalidateFloorQueries, realtime.status]);

  return realtime;
}

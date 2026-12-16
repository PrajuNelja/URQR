import { useContext, useEffect, useRef } from "react";
import { QueryClientContext, type QueryClient } from "@tanstack/react-query";
import { useNotification } from "../../../components/Notification/useNotification";
import { useAuthStore } from "../../../lib/authStore";
import {
  centrifugoClient,
  teardownCentrifugoSession,
  type CatalogUpdatedEvent,
} from "../../../lib/centrifugo/centrifugoClient";
import {
  useCentrifugoStore,
  type CentrifugoStatus,
  type OrderCreatedEvent,
} from "../../../lib/centrifugo/centrifugoStore";
import {
  clearRealtimeTokenCache,
  fetchChairSubscriptions,
} from "../../../lib/centrifugo/realtimeTokenApi";
import { queryClient as appQueryClient } from "../../../queryClient";
import { invalidateCatalogSync } from "./useCatalogSync";

function isCookRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.trim().toUpperCase();
  return normalized === "COOK" || normalized === "ROLE_COOK";
}

function isWaiterRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.trim().toUpperCase();
  return normalized === "WAITER" || normalized === "ROLE_WAITER";
}

type RealtimeChannelMode = "COOK" | "WAITER" | "STAFF";

export interface UseCentrifugoOptions {
  enabled?: boolean;
  onOrder?: (event: OrderCreatedEvent) => void;
  onOrderPaid?: (event: OrderCreatedEvent) => void;
  onOrderStatusChanged?: (event: OrderCreatedEvent) => void;
  onCatalogUpdated?: (event: CatalogUpdatedEvent) => void;
}

export interface UseCentrifugoResult {
  status: CentrifugoStatus;
  isConnected: boolean;
  ordersChannel: string | null;
  catalogChannel: string | null;
  kitchenChannel: string | null;
  lastOrder: OrderCreatedEvent | null;
  lastOrderPaid: OrderCreatedEvent | null;
  lastOrderStatusChange: OrderCreatedEvent | null;
  unreadCount: number;
}

interface ConsumerCallbacks {
  onOrder?: (event: OrderCreatedEvent) => void;
  onOrderPaid?: (event: OrderCreatedEvent) => void;
  onOrderStatusChanged?: (event: OrderCreatedEvent) => void;
  onCatalogUpdated?: (event: CatalogUpdatedEvent) => void;
  queryClient: QueryClient;
}

// Shared connection registry so multiple consumers (PosLayout, Billing, Dashboard)
// share one Centrifuge client instance without duplicate connections or premature teardown.
const activeConsumers = new Map<symbol, ConsumerCallbacks>();
let connectedSessionKey: string | null = null;

function buildSessionKey(tenantId: string, accessToken: string, channelMode: RealtimeChannelMode): string {
  return `${tenantId}:${accessToken}:${channelMode}`;
}

function dispatchOrderToConsumers(event: OrderCreatedEvent): void {
  activeConsumers.forEach((consumer) => {
    consumer.onOrder?.(event);
    if (
      event.eventType === "order.paid" ||
      event.eventType === "payment.recorded"
    ) {
      consumer.onOrderPaid?.(event);
    } else if (event.eventType === "order.status_changed") {
      consumer.onOrderStatusChanged?.(event);
    }
  });
}

function ensureSharedConnection(
  tenantId: string,
  accessToken: string,
  channelMode: RealtimeChannelMode,
): void {
  const nextSessionKey = buildSessionKey(tenantId, accessToken, channelMode);
  if (connectedSessionKey === nextSessionKey) {
    return;
  }

  if (connectedSessionKey !== null) {
    teardownCentrifugoSession();
  }

  connectedSessionKey = nextSessionKey;

  if (channelMode === "COOK") {
    centrifugoClient.subscribeToKitchen();
    centrifugoClient.connect();
    return;
  }

  if (channelMode === "WAITER") {
    centrifugoClient.subscribeToCatalog(undefined, (event) => {
      const seenClients = new Set<QueryClient>();
      activeConsumers.forEach((consumer) => {
        if (!seenClients.has(consumer.queryClient)) {
          seenClients.add(consumer.queryClient);
          void invalidateCatalogSync(consumer.queryClient, tenantId);
        }
        consumer.onCatalogUpdated?.(event);
      });
    });

    void fetchChairSubscriptions()
      .then((chairSubs) => {
        if (connectedSessionKey !== nextSessionKey) return;
        for (const chairSub of chairSubs) {
          centrifugoClient.subscribeToChair(
            chairSub.channel,
            dispatchOrderToConsumers,
          );
        }
      })
      .catch(() => {
        // Chair subscriptions will be retried on next session refresh if token fetch fails.
      });

    centrifugoClient.connect();
    return;
  }

  centrifugoClient.subscribeToOrders(undefined, dispatchOrderToConsumers);

  centrifugoClient.subscribeToCatalog(undefined, (event) => {
    const seenClients = new Set<QueryClient>();
    activeConsumers.forEach((consumer) => {
      if (!seenClients.has(consumer.queryClient)) {
        seenClients.add(consumer.queryClient);
        void invalidateCatalogSync(consumer.queryClient, tenantId);
      }
      consumer.onCatalogUpdated?.(event);
    });
  });

  centrifugoClient.connect();
}

function releaseSharedConnection(): void {
  if (connectedSessionKey === null) {
    return;
  }
  connectedSessionKey = null;
  centrifugoClient.disconnect();
  clearRealtimeTokenCache();
}

/**
 * Connects the singleton Centrifugo client for authenticated POS sessions,
 * subscribes once to hotel-scoped orders and catalog channels, and lets
 * Billing / Dashboard hooks share the connection cleanly with zero duplicate clients.
 */
export function useCentrifugo(options: UseCentrifugoOptions = {}): UseCentrifugoResult {
  const {
    enabled = true,
    onOrder,
    onOrderPaid,
    onOrderStatusChanged,
    onCatalogUpdated,
  } = options;

  const contextQueryClient = useContext(QueryClientContext);
  const queryClient = contextQueryClient ?? appQueryClient;
  const accessToken = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.tenantId);
  const userRole = useAuthStore((state) => state.user?.role);
  const cookOnly = isCookRole(userRole);
  const waiterOnly = isWaiterRole(userRole);
  const channelMode: RealtimeChannelMode = cookOnly
    ? "COOK"
    : waiterOnly
      ? "WAITER"
      : "STAFF";
  const status = useCentrifugoStore((state) => state.status);
  const lastOrder = useCentrifugoStore((state) => state.lastOrder);
  const lastOrderPaid = useCentrifugoStore((state) => state.lastOrderPaid);
  const lastOrderStatusChange = useCentrifugoStore(
    (state) => state.lastOrderStatusChange,
  );
  const unreadCount = useCentrifugoStore((state) => state.unreadCount);
  const notification = useNotification();

  const callbacksRef = useRef<ConsumerCallbacks>({
    onOrder,
    onOrderPaid,
    onOrderStatusChanged,
    onCatalogUpdated,
    queryClient,
  });

  useEffect(() => {
    callbacksRef.current = {
      onOrder,
      onOrderPaid,
      onOrderStatusChanged,
      onCatalogUpdated,
      queryClient,
    };
  }, [onOrder, onOrderPaid, onOrderStatusChanged, onCatalogUpdated, queryClient]);

  const notificationRef = useRef(notification);
  useEffect(() => {
    notificationRef.current = notification;
  }, [notification]);

  const isAuthenticated = Boolean(enabled && accessToken && tenantId);
  const ordersChannel =
    tenantId && channelMode === "STAFF" ? centrifugoClient.getChannelName() : null;
  const catalogChannel =
    tenantId && channelMode !== "COOK"
      ? centrifugoClient.getCatalogChannelName()
      : null;
  const kitchenChannel =
    tenantId && channelMode === "COOK"
      ? centrifugoClient.getKitchenChannelName()
      : null;

  useEffect(() => {
    const consumerId = Symbol("useCentrifugoConsumer");

    if (!isAuthenticated || !tenantId || !accessToken) {
      activeConsumers.delete(consumerId);
      const hasSession = Boolean(useAuthStore.getState().accessToken && tenantId);
      if (!hasSession) {
        connectedSessionKey = null;
        teardownCentrifugoSession();
      } else if (activeConsumers.size === 0) {
        releaseSharedConnection();
      }
      return;
    }

    activeConsumers.set(consumerId, {
      onOrder: (event) => callbacksRef.current.onOrder?.(event),
      onOrderPaid: (event) => callbacksRef.current.onOrderPaid?.(event),
      onOrderStatusChanged: (event) =>
        callbacksRef.current.onOrderStatusChanged?.(event),
      onCatalogUpdated: (event) =>
        callbacksRef.current.onCatalogUpdated?.(event),
      queryClient,
    });

    centrifugoClient.setToastHandler((message, type = "info") => {
      notificationRef.current.notify(message, type);
    });

    ensureSharedConnection(tenantId, accessToken, channelMode);

    return () => {
      activeConsumers.delete(consumerId);
      if (activeConsumers.size === 0) {
        releaseSharedConnection();
      }
    };
  }, [accessToken, channelMode, isAuthenticated, queryClient, tenantId]);

  return {
    status,
    isConnected: status === "connected",
    ordersChannel,
    catalogChannel,
    kitchenChannel,
    lastOrder,
    lastOrderPaid,
    lastOrderStatusChange,
    unreadCount,
  };
}

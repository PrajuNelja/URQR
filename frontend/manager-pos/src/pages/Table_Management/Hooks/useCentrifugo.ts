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
import { queryClient as appQueryClient } from "../../../queryClient";
import { invalidateCatalogSync } from "./useCatalogSync";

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
let connectedTenantId: string | null = null;

function ensureSharedConnection(tenantId: string): void {
  if (connectedTenantId === tenantId) {
    return;
  }

  if (connectedTenantId !== null) {
    centrifugoClient.disconnect();
  }

  connectedTenantId = tenantId;

  centrifugoClient.subscribeToOrders(undefined, (event) => {
    activeConsumers.forEach((consumer) => {
      consumer.onOrder?.(event);
      if (event.eventType === "order.paid") {
        consumer.onOrderPaid?.(event);
      } else if (event.eventType === "order.status_changed") {
        consumer.onOrderStatusChanged?.(event);
      }
    });
  });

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
  if (connectedTenantId === null) {
    return;
  }
  connectedTenantId = null;
  centrifugoClient.disconnect();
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
  const ordersChannel = tenantId ? centrifugoClient.getChannelName() : null;
  const catalogChannel = tenantId ? centrifugoClient.getCatalogChannelName() : null;

  useEffect(() => {
    const consumerId = Symbol("useCentrifugoConsumer");

    if (!isAuthenticated || !tenantId) {
      activeConsumers.delete(consumerId);
      const hasSession = Boolean(useAuthStore.getState().accessToken && tenantId);
      if (!hasSession) {
        connectedTenantId = null;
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

    ensureSharedConnection(tenantId);

    return () => {
      activeConsumers.delete(consumerId);
      if (activeConsumers.size === 0) {
        releaseSharedConnection();
      }
    };
  }, [isAuthenticated, queryClient, tenantId]);

  return {
    status,
    isConnected: status === "connected",
    ordersChannel,
    catalogChannel,
    lastOrder,
    lastOrderPaid,
    lastOrderStatusChange,
    unreadCount,
  };
}

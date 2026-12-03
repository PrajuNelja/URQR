import { useContext, useEffect, useRef } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useNotification } from "../../../components/Notification/useNotification";
import { useAuthStore } from "../../../lib/authStore";
import {
  centrifugoClient,
  type CatalogUpdatedEvent,
} from "../../../lib/centrifugo/centrifugoClient";
import {
  useCentrifugoStore,
  type CentrifugoStatus,
  type OrderCreatedEvent,
} from "../../../lib/centrifugo/centrifugoStore";
import { clearRealtimeTokenCache } from "../../../lib/centrifugo/realtimeTokenApi";
import { queryClient as appQueryClient } from "../../../queryClient";
import { invalidateCatalogSync } from "./useCatalogSync";

export interface UseCentrifugoOptions {
  enabled?: boolean;
  onOrder?: (event: OrderCreatedEvent) => void;
  onCatalogUpdated?: (event: CatalogUpdatedEvent) => void;
}

export interface UseCentrifugoResult {
  status: CentrifugoStatus;
  isConnected: boolean;
  ordersChannel: string | null;
  catalogChannel: string | null;
  lastOrder: OrderCreatedEvent | null;
  unreadCount: number;
}

/**
 * Connects the singleton Centrifugo client for authenticated POS sessions,
 * subscribes to hotel-scoped orders and catalog channels, and triggers live
 * catalog refetch when `catalog.updated` publications arrive.
 */
export function useCentrifugo(options: UseCentrifugoOptions = {}): UseCentrifugoResult {
  const { enabled = true, onOrder, onCatalogUpdated } = options;

  const contextQueryClient = useContext(QueryClientContext);
  const queryClient = contextQueryClient ?? appQueryClient;
  const accessToken = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.tenantId);
  const status = useCentrifugoStore((state) => state.status);
  const lastOrder = useCentrifugoStore((state) => state.lastOrder);
  const unreadCount = useCentrifugoStore((state) => state.unreadCount);
  const notification = useNotification();

  const onOrderRef = useRef(onOrder);
  const onCatalogUpdatedRef = useRef(onCatalogUpdated);
  const notificationRef = useRef(notification);
  const queryClientRef = useRef(queryClient);

  useEffect(() => {
    onOrderRef.current = onOrder;
  }, [onOrder]);

  useEffect(() => {
    onCatalogUpdatedRef.current = onCatalogUpdated;
  }, [onCatalogUpdated]);

  useEffect(() => {
    notificationRef.current = notification;
  }, [notification]);

  useEffect(() => {
    queryClientRef.current = queryClient;
  }, [queryClient]);

  const isAuthenticated = Boolean(enabled && accessToken && tenantId);
  const ordersChannel = tenantId ? centrifugoClient.getChannelName() : null;
  const catalogChannel = tenantId ? centrifugoClient.getCatalogChannelName() : null;

  useEffect(() => {
    if (!isAuthenticated) {
      centrifugoClient.disconnect();
      clearRealtimeTokenCache();
      return;
    }

    centrifugoClient.setToastHandler((message, type = "info") => {
      notificationRef.current.notify(message, type);
    });

    centrifugoClient.subscribeToOrders(undefined, (event) => {
      onOrderRef.current?.(event);
    });
    centrifugoClient.subscribeToCatalog(undefined, (event) => {
      void invalidateCatalogSync(queryClientRef.current, tenantId);
      onCatalogUpdatedRef.current?.(event);
    });
    centrifugoClient.connect();

    return () => {
      centrifugoClient.disconnect();
    };
  }, [isAuthenticated, tenantId]);

  return {
    status,
    isConnected: status === "connected",
    ordersChannel,
    catalogChannel,
    lastOrder,
    unreadCount,
  };
}

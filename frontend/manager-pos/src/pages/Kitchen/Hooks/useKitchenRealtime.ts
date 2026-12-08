import { useEffect, useRef } from "react";
import type { PublicationContext } from "centrifuge";

import { useAuthStore } from "../../../lib/authStore";
import { centrifugoClient } from "../../../lib/centrifugo/centrifugoClient";
import {
  useCentrifugoStore,
  type CentrifugoStatus,
} from "../../../lib/centrifugo/centrifugoStore";
import { fetchRealtimeToken } from "../../../lib/centrifugo/realtimeTokenApi";
import {
  KitchenOrderTicketSchema,
  KitchenStatusSchema,
  type KitchenCancelledAlert,
  type KitchenDisplayTicket,
  type KitchenRealtimeTicketEvent,
} from "./kitchenTypes";

const MAX_SEEN_EVENT_IDS = 500;

export interface KitchenChannelSubscription {
  state?: string;
  on: (event: "publication", cb: (ctx: PublicationContext) => void) => unknown;
  off?: (event: "publication", cb: (ctx: PublicationContext) => void) => unknown;
  subscribe: () => void;
  unsubscribe: () => void;
}

export interface KitchenCentrifugeLikeClient {
  getSubscription: (channel: string) => KitchenChannelSubscription | null;
  newSubscription: (
    channel: string,
    options?: { getToken?: () => Promise<string> },
  ) => KitchenChannelSubscription;
  removeSubscription?: (sub: KitchenChannelSubscription) => void;
}

export interface UseKitchenRealtimeOptions {
  enabled?: boolean;
  onKitchenEvent?: (event: KitchenRealtimeTicketEvent) => void;
  onOrderCancelled?: (alert: KitchenCancelledAlert) => void;
  onReconnect?: () => void;
  clientOverride?: KitchenCentrifugeLikeClient;
  getKitchenToken?: (forceRefresh?: boolean) => Promise<string>;
}

export interface UseKitchenRealtimeResult {
  status: CentrifugoStatus;
  isConnected: boolean;
  kitchenChannel: string | null;
  ordersChannel: string | null;
}

async function defaultGetKitchenToken(forceRefresh = false): Promise<string> {
  const tokenPair = (await fetchRealtimeToken(forceRefresh)) as unknown as Record<
    string,
    unknown
  >;
  if (typeof tokenPair.kitchenSubscriptionToken === "string") {
    return tokenPair.kitchenSubscriptionToken;
  }
  return typeof tokenPair.subscriptionToken === "string"
    ? tokenPair.subscriptionToken
    : "";
}

function recordSeenEventId(seenSet: Set<string>, eventId?: string): boolean {
  if (!eventId) return false;
  if (seenSet.has(eventId)) return true;
  if (seenSet.size >= MAX_SEEN_EVENT_IDS) {
    const oldest = seenSet.values().next().value;
    if (oldest !== undefined) {
      seenSet.delete(oldest);
    }
  }
  seenSet.add(eventId);
  return false;
}

export function parseKitchenRealtimePayload(
  data: unknown,
  activeTenantId: string | null,
): KitchenRealtimeTicketEvent | null {
  if (!data || typeof data !== "object") return null;

  const raw = data as Record<string, unknown>;
  const eventHotelId =
    typeof raw.hotelId === "string" ? raw.hotelId : undefined;
  if (eventHotelId && activeTenantId && eventHotelId !== activeTenantId) {
    return null;
  }

  const rawType =
    typeof raw.type === "string"
      ? raw.type
      : typeof raw.event === "string"
        ? raw.event
        : typeof raw.eventType === "string"
          ? raw.eventType
          : "";
  const normalizedType = rawType.toLowerCase();

  if (
    normalizedType !== "order.kitchen_status_changed" &&
    normalizedType !== "order.status_changed" &&
    normalizedType !== "order.paid" &&
    normalizedType !== "order.created" &&
    normalizedType !== "kitchen.status_changed" &&
    normalizedType !== "kitchen.order_created" &&
    normalizedType !== "kitchen.order_cancelled"
  ) {
    return null;
  }

  const payload =
    raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
      ? (raw.payload as Record<string, unknown>)
      : raw;

  const orderId = String(payload.orderId ?? payload.id ?? raw.orderId ?? raw.id ?? "");
  if (!orderId) return null;

  const orderNumberRaw = payload.orderNumber ?? raw.orderNumber;
  const orderNumber =
    typeof orderNumberRaw === "string" ? orderNumberRaw : undefined;

  const parsedKitchenStatus = KitchenStatusSchema.safeParse(
    payload.kitchenStatus ?? raw.kitchenStatus,
  );

  const parsedTicket = KitchenOrderTicketSchema.safeParse(
    payload.ticket ?? payload,
  );
  const ticket: KitchenDisplayTicket | undefined = parsedTicket.success
    ? parsedTicket.data
    : undefined;

  return {
    eventId: typeof raw.eventId === "string" ? raw.eventId : undefined,
    hotelId: eventHotelId,
    eventType: normalizedType,
    orderId,
    orderNumber: orderNumber ?? ticket?.orderNumber,
    kitchenStatus: parsedKitchenStatus.success
      ? parsedKitchenStatus.data
      : ticket?.kitchenStatus,
    status:
      typeof (payload.status ?? raw.status) === "string"
        ? String(payload.status ?? raw.status)
        : undefined,
    reason: typeof payload.reason === "string" ? payload.reason : undefined,
    kitchenUpdatedAt:
      typeof payload.kitchenUpdatedAt === "string"
        ? payload.kitchenUpdatedAt
        : undefined,
    createdAt:
      typeof payload.createdAt === "string" ? payload.createdAt : undefined,
    ticket,
  };
}

/**
 * Subscribes to Centrifugo `hotel:{hotelId}:kitchen` and `hotel:{hotelId}:orders`
 * for real-time KDS ticket transitions and mid-prep order cancellations,
 * with bounded `eventId` deduplication and reconnect resync handling.
 */
export function useKitchenRealtime({
  enabled = true,
  onKitchenEvent,
  onOrderCancelled,
  onReconnect,
  clientOverride,
  getKitchenToken = defaultGetKitchenToken,
}: UseKitchenRealtimeOptions = {}): UseKitchenRealtimeResult {
  const accessToken = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.tenantId);
  const status = useCentrifugoStore((state) => state.status);

  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const callbacksRef = useRef({
    onKitchenEvent,
    onOrderCancelled,
    onReconnect,
  });

  useEffect(() => {
    callbacksRef.current = {
      onKitchenEvent,
      onOrderCancelled,
      onReconnect,
    };
  }, [onKitchenEvent, onOrderCancelled, onReconnect]);

  const wasOfflineOrDroppedRef = useRef(false);
  useEffect(() => {
    if (status === "disconnected" || status === "connecting") {
      wasOfflineOrDroppedRef.current = true;
      return;
    }

    if (status === "connected" && wasOfflineOrDroppedRef.current) {
      wasOfflineOrDroppedRef.current = false;
      callbacksRef.current.onReconnect?.();
    }
  }, [status]);

  const isAuthenticated = Boolean(enabled && accessToken && tenantId);
  const kitchenChannel = tenantId ? `hotel:${tenantId}:kitchen` : null;
  const ordersChannel = tenantId ? `hotel:${tenantId}:orders` : null;

  useEffect(() => {
    if (!isAuthenticated || !tenantId || !kitchenChannel || !ordersChannel) {
      return;
    }

    const dispatchParsedEvent = (parsed: KitchenRealtimeTicketEvent | null) => {
      if (!parsed) return;
      if (recordSeenEventId(seenEventIdsRef.current, parsed.eventId)) {
        return;
      }

      if (
        parsed.eventType === "kitchen.order_cancelled" ||
        (parsed.eventType === "order.status_changed" &&
          parsed.status?.toUpperCase() === "CANCELLED")
      ) {
        callbacksRef.current.onOrderCancelled?.({
          orderId: parsed.orderId,
          orderNumber: parsed.orderNumber ?? parsed.orderId,
          reason: parsed.reason,
          cancelledAt: parsed.kitchenUpdatedAt ?? new Date().toISOString(),
          eventId: parsed.eventId,
        });
      }

      callbacksRef.current.onKitchenEvent?.(parsed);
    };

    const client: KitchenCentrifugeLikeClient =
      clientOverride ??
      (centrifugoClient.getClient() as unknown as KitchenCentrifugeLikeClient);

    let createdKitchenSub = false;
    let kitchenSub = client.getSubscription(kitchenChannel);
    if (!kitchenSub) {
      createdKitchenSub = true;
      kitchenSub = client.newSubscription(kitchenChannel, {
        getToken: () => getKitchenToken(false),
      });
    }

    const handleKitchenPublication = (ctx: PublicationContext) => {
      dispatchParsedEvent(parseKitchenRealtimePayload(ctx.data, tenantId));
    };

    kitchenSub.on("publication", handleKitchenPublication);
    if (kitchenSub.state !== "subscribed" && kitchenSub.state !== "subscribing") {
      kitchenSub.subscribe();
    }

    const normalizedRole = useAuthStore.getState().user?.role?.trim().toUpperCase();
    const isCookOnly = normalizedRole === "COOK" || normalizedRole === "ROLE_COOK";

    let createdOrdersSub = false;
    let ordersSub: KitchenChannelSubscription | null = null;
    const handleOrdersPublication = (ctx: PublicationContext) => {
      dispatchParsedEvent(parseKitchenRealtimePayload(ctx.data, tenantId));
    };

    if (clientOverride) {
      ordersSub = clientOverride.getSubscription(ordersChannel);
      if (!ordersSub) {
        createdOrdersSub = true;
        ordersSub = clientOverride.newSubscription(ordersChannel);
      }
      ordersSub.on("publication", handleOrdersPublication);
      if (ordersSub.state !== "subscribed" && ordersSub.state !== "subscribing") {
        ordersSub.subscribe();
      }
    } else if (!isCookOnly) {
      ordersSub = centrifugoClient.subscribeToOrders(
        ordersChannel,
      ) as unknown as KitchenChannelSubscription;
      ordersSub.on("publication", handleOrdersPublication);
      centrifugoClient.connect();
    } else {
      // COOK accounts receive only kitchenSubscriptionToken (orders token is null by backend design).
      centrifugoClient.connect();
    }

    return () => {
      kitchenSub?.off?.("publication", handleKitchenPublication);
      if (createdKitchenSub && kitchenSub) {
        kitchenSub.unsubscribe();
        client.removeSubscription?.(kitchenSub);
      }
      ordersSub?.off?.("publication", handleOrdersPublication);
      if (clientOverride && ordersSub && createdOrdersSub) {
        ordersSub.unsubscribe();
        clientOverride.removeSubscription?.(ordersSub);
      }
    };
  }, [
    clientOverride,
    getKitchenToken,
    isAuthenticated,
    kitchenChannel,
    ordersChannel,
    tenantId,
  ]);

  return {
    status,
    isConnected: status === "connected",
    kitchenChannel,
    ordersChannel,
  };
}

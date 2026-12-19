import {
  Centrifuge,
  type PublicationContext,
  type StateContext,
  type Subscription,
} from "centrifuge";
import {
  PublicOrderStatusSchema,
  type PublicOrderStatus,
} from "@urqr/types";
import { fetchPublicRealtimeToken } from "./customerApi";

export type PublicRealtimeConnectionState =
  | "idle"
  | "connecting"
  | "connected"
  | "disconnected";

export interface PublicOrderStatusEvent {
  eventId?: string;
  orderId: string;
  kitchenStatus?: PublicOrderStatus;
  itemId?: string;
  itemKitchenStatus?: PublicOrderStatus;
  paymentStatus?: string;
  paymentMode?: string;
  receiptNumber?: string;
  settledBy?: string;
  waiterPaymentMode?: "CASH" | "UPI" | "CARD" | null;
  waiterUpiUri?: string | null;
  waiterPaymentAmountPaise?: number | null;
  itemsUpdated?: boolean;
  updatedAt?: string;
}

export interface SubscribePublicOrderOptions {
  orderId: string;
  trackingToken: string;
  wsUrl?: string;
  onStatusChange?: (event: PublicOrderStatusEvent) => void;
  onConnectionStateChange?: (state: PublicRealtimeConnectionState) => void;
}

const DEFAULT_CENTRIFUGO_URL = "ws://localhost:8000/connection/websocket";
const CENTRIFUGO_WS_PATH = "/connection/websocket";

function resolveWebSocketUrl(rawUrl: string): string {
  if (!rawUrl.startsWith("/")) {
    return rawUrl;
  }
  if (typeof window !== "undefined" && window.location?.host) {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}${rawUrl}`;
  }
  return rawUrl;
}

export function getPublicCentrifugoUrl(): string {
  const envUrl = import.meta.env.VITE_CENTRIFUGO_URL || import.meta.env.VITE_CENTRIFUGO_WS_URL;
  if (envUrl) {
    return resolveWebSocketUrl(envUrl);
  }
  if (
    !import.meta.env.VITEST &&
    typeof window !== "undefined" &&
    window.location?.host &&
    !("__TAURI_INTERNALS__" in window)
  ) {
    return resolveWebSocketUrl(CENTRIFUGO_WS_PATH);
  }
  return DEFAULT_CENTRIFUGO_URL;
}

export function parsePublicOrderPublication(
  data: unknown,
  fallbackOrderId: string,
): PublicOrderStatusEvent | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const raw = data as Record<string, unknown>;
  const payload =
    raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
      ? (raw.payload as Record<string, unknown>)
      : raw;

  const itemIdRaw = payload.itemId ?? raw.itemId ?? payload.orderItemId ?? raw.orderItemId;
  const itemId = typeof itemIdRaw === "string" && itemIdRaw.trim()
    ? itemIdRaw.trim()
    : undefined;
  const orderStatusCandidate =
    payload.orderKitchenStatus ?? raw.orderKitchenStatus ??
    (itemId ? undefined : payload.kitchenStatus ?? raw.kitchenStatus ?? payload.status ?? raw.status);
  const itemStatusCandidate =
    payload.itemKitchenStatus ?? raw.itemKitchenStatus ?? payload.itemStatus ?? raw.itemStatus ??
    (itemId ? payload.kitchenStatus ?? raw.kitchenStatus ?? payload.status ?? raw.status : undefined);
  const parsedStatus = PublicOrderStatusSchema.safeParse(orderStatusCandidate);
  const parsedItemStatus = PublicOrderStatusSchema.safeParse(itemStatusCandidate);

  const paymentStatusRaw = payload.paymentStatus ?? raw.paymentStatus;
  const paymentStatus =
    typeof paymentStatusRaw === "string" && paymentStatusRaw.trim()
      ? paymentStatusRaw.trim()
      : undefined;

  const paymentModeRaw =
    payload.paymentMethod ??
    raw.paymentMethod ??
    payload.paymentMode ??
    raw.paymentMode;
  const paymentMode =
    typeof paymentModeRaw === "string" && paymentModeRaw.trim()
      ? paymentModeRaw.trim()
      : undefined;

  const receiptNumberRaw = payload.receiptNumber ?? raw.receiptNumber;
  const receiptNumber =
    typeof receiptNumberRaw === "string" && receiptNumberRaw.trim()
      ? receiptNumberRaw.trim()
      : undefined;

  const settledByRaw = payload.settledBy ?? raw.settledBy;
  const settledBy =
    typeof settledByRaw === "string" && settledByRaw.trim()
      ? settledByRaw.trim()
      : undefined;

  const hasWaiterSelectionKey =
    "waiterPaymentMode" in payload || "waiterPaymentMode" in raw;
  const rawWaiterMode = payload.waiterPaymentMode ?? raw.waiterPaymentMode;
  const waiterPaymentMode: "CASH" | "UPI" | "CARD" | null | undefined =
    typeof rawWaiterMode === "string" &&
    ["CASH", "UPI", "CARD"].includes(rawWaiterMode.trim().toUpperCase())
      ? (rawWaiterMode.trim().toUpperCase() as "CASH" | "UPI" | "CARD")
      : hasWaiterSelectionKey && rawWaiterMode === null
        ? null
        : undefined;

  const rawWaiterUpiUri = payload.waiterUpiUri ?? raw.waiterUpiUri;
  const waiterUpiUri: string | null | undefined =
    typeof rawWaiterUpiUri === "string" && rawWaiterUpiUri.trim()
      ? rawWaiterUpiUri.trim()
      : "waiterUpiUri" in payload || "waiterUpiUri" in raw
        ? null
        : undefined;

  const rawWaiterAmount =
    payload.waiterPaymentAmountPaise ?? raw.waiterPaymentAmountPaise;
  const waiterPaymentAmountPaise: number | null | undefined =
    typeof rawWaiterAmount === "number" && Number.isFinite(rawWaiterAmount)
      ? rawWaiterAmount
      : "waiterPaymentAmountPaise" in payload || "waiterPaymentAmountPaise" in raw
        ? null
        : undefined;

  const itemsUpdated = Boolean(payload.itemsUpdated ?? raw.itemsUpdated);

  if (
    !parsedStatus.success &&
    !parsedItemStatus.success &&
    !paymentStatus &&
    !hasWaiterSelectionKey &&
    !itemsUpdated
  ) {
    return null;
  }

  const orderIdRaw = payload.orderId ?? raw.orderId ?? fallbackOrderId;
  const orderId = typeof orderIdRaw === "string" && orderIdRaw.trim()
    ? orderIdRaw.trim()
    : fallbackOrderId;

  const eventId =
    typeof raw.eventId === "string" && raw.eventId.trim()
      ? raw.eventId.trim()
      : undefined;

  const updatedAtRaw =
    payload.kitchenUpdatedAt ??
    payload.receiptCreatedAt ??
    payload.paidAt ??
    payload.updatedAt ??
    raw.kitchenUpdatedAt ??
    raw.receiptCreatedAt ??
    raw.paidAt ??
    raw.updatedAt;
  const updatedAt =
    typeof updatedAtRaw === "string" && updatedAtRaw.trim()
      ? updatedAtRaw.trim()
      : undefined;

  return {
    ...(eventId ? { eventId } : {}),
    orderId,
    ...(parsedStatus.success ? { kitchenStatus: parsedStatus.data } : {}),
    ...(itemId && parsedItemStatus.success
      ? { itemId, itemKitchenStatus: parsedItemStatus.data }
      : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(paymentMode ? { paymentMode } : {}),
    ...(receiptNumber ? { receiptNumber } : {}),
    ...(settledBy ? { settledBy } : {}),
    ...(waiterPaymentMode !== undefined ? { waiterPaymentMode } : {}),
    ...(waiterUpiUri !== undefined ? { waiterUpiUri } : {}),
    ...(waiterPaymentAmountPaise !== undefined
      ? { waiterPaymentAmountPaise }
      : {}),
    ...(itemsUpdated ? { itemsUpdated: true } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

/**
 * Connects read-only to Centrifugo for a single customer order channel
 * `hotel:{hotelId}:order:{orderId}` and returns a cleanup teardown function.
 */
export function subscribeToPublicOrder(
  options: SubscribePublicOrderOptions,
): () => void {
  const { orderId, trackingToken, wsUrl, onStatusChange, onConnectionStateChange } =
    options;

  let disposed = false;
  let client: Centrifuge | null = null;
  let subscription: Subscription | null = null;
  const seenEventIds = new Set<string>();

  const emitState = (state: PublicRealtimeConnectionState) => {
    if (!disposed) {
      onConnectionStateChange?.(state);
    }
  };

  emitState("connecting");

  void (async () => {
    try {
      const tokenResponse = await fetchPublicRealtimeToken(orderId, trackingToken);
      if (disposed) return;

      // In standalone Wave 1 mock mode, avoid opening a dead socket to :8000.
      if (tokenResponse.connectionToken.startsWith("mock-")) {
        emitState("connected");
        return;
      }

      const resolvedUrl = wsUrl
        ? resolveWebSocketUrl(wsUrl)
        : getPublicCentrifugoUrl();

      client = new Centrifuge(resolvedUrl, {
        token: tokenResponse.connectionToken,
        minReconnectDelay: 1000,
        maxReconnectDelay: 10000,
        getToken: async () => {
          const fresh = await fetchPublicRealtimeToken(orderId, trackingToken);
          return fresh.connectionToken;
        },
      });

      client.on("state", (ctx: StateContext) => {
        if (ctx.newState === "connected") {
          emitState("connected");
        } else if (ctx.newState === "connecting") {
          emitState("connecting");
        } else {
          emitState("disconnected");
        }
      });

      subscription = client.newSubscription(tokenResponse.channel, {
        token: tokenResponse.subscriptionToken,
        getToken: async () => {
          const fresh = await fetchPublicRealtimeToken(orderId, trackingToken);
          return fresh.subscriptionToken;
        },
      });

      subscription.on("publication", (ctx: PublicationContext) => {
        const parsed = parsePublicOrderPublication(ctx.data, orderId);
        if (!parsed) return;
        if (parsed.eventId) {
          if (seenEventIds.has(parsed.eventId)) return;
          seenEventIds.add(parsed.eventId);
        }
        onStatusChange?.(parsed);
      });

      subscription.subscribe();
      client.connect();
    } catch {
      emitState("disconnected");
    }
  })();

  return () => {
    disposed = true;
    if (subscription) {
      subscription.unsubscribe();
      client?.removeSubscription(subscription);
      subscription = null;
    }
    if (client) {
      client.disconnect();
      client = null;
    }
    seenEventIds.clear();
  };
}

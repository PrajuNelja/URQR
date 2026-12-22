import {
  Centrifuge,
  type Subscription,
  type PublicationContext,
  type DisconnectedContext,
  type ErrorContext,
  type StateContext,
  type SubscriptionErrorContext,
  type UnsubscribedContext,
} from "centrifuge";
import { useAuthStore } from "../authStore";
import {
  useCentrifugoStore,
  type CentrifugoStatus,
  type OrderCreatedEvent,
} from "./centrifugoStore";
import {
  clearRealtimeTokenCache,
  fetchCatalogSubscriptionToken,
  fetchChairSubscriptionToken,
  fetchKitchenSubscriptionToken,
  fetchOrdersSubscriptionToken,
  fetchRealtimeConnectionToken,
  fetchRealtimeToken,
  getCachedRealtimeTokenExpiresAt,
} from "./realtimeTokenApi";

export interface CentrifugoConfig {
  url?: string;
  minReconnectDelay?: number;
  maxReconnectDelay?: number;
  getToken?: (forceRefresh?: boolean) => Promise<string> | string;
  onToast?: (message: string, type?: "info" | "success" | "warning") => void;
}

export interface CatalogUpdatedEvent {
  eventId?: string;
  hotelId?: string;
  type: "catalog.updated";
  payload: Record<string, unknown>;
}

export const DEFAULT_CENTRIFUGO_URL = "ws://localhost:8000/connection/websocket";
export const CENTRIFUGO_WS_PATH = "/connection/websocket";
export const DEFAULT_MIN_RECONNECT_DELAY = 1000; // 1s
export const DEFAULT_MAX_RECONNECT_DELAY = 10000; // 10s
const PROACTIVE_REFRESH_BUFFER_MS = 35_000;
const MAX_AUTH_RECOVERY_ATTEMPTS = 3;

function unwrapTenantEnvelope(data: unknown): {
  raw: Record<string, unknown>;
  payload: Record<string, unknown>;
  eventType?: string;
  eventId?: string;
  hotelId?: string;
} | null {
  if (!data || typeof data !== "object") return null;

  const raw = data as Record<string, unknown>;
  const activeTenantId = useAuthStore.getState().tenantId;
  const eventHotelId = typeof raw.hotelId === "string" ? raw.hotelId : undefined;
  if (eventHotelId && activeTenantId && eventHotelId !== activeTenantId) {
    return null;
  }

  const eventType =
    typeof raw.type === "string"
      ? raw.type
      : typeof raw.event === "string"
        ? raw.event
        : undefined;

  const payload =
    raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
      ? (raw.payload as Record<string, unknown>)
      : raw;

  return {
    raw,
    payload,
    eventType,
    eventId: typeof raw.eventId === "string" ? raw.eventId : undefined,
    hotelId: eventHotelId,
  };
}

function isTokenAuthIssue(code?: number, message?: string): boolean {
  if (code === 401 || code === 109 || code === 1 || code === 3014 || code === 2502) {
    return true;
  }
  return typeof message === "string" && /401|expired|unauthorized/i.test(message);
}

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

function getDefaultCentrifugoUrl(): string {
  const envUrl =
    typeof import.meta !== "undefined"
      ? import.meta.env?.VITE_CENTRIFUGO_URL || import.meta.env?.VITE_CENTRIFUGO_WS_URL
      : undefined;
  if (envUrl) {
    return resolveWebSocketUrl(envUrl);
  }

  const isBrowserOrigin =
    typeof import.meta !== "undefined" &&
    !import.meta.env?.VITEST &&
    typeof window !== "undefined" &&
    Boolean(window.location?.host) &&
    !("__TAURI_INTERNALS__" in window);

  if (isBrowserOrigin) {
    return resolveWebSocketUrl(CENTRIFUGO_WS_PATH);
  }

  return DEFAULT_CENTRIFUGO_URL;
}

export class CentrifugoClientManager {
  private client: Centrifuge | null = null;
  private subscriptions: Map<string, Subscription> = new Map();
  private config: CentrifugoConfig;
  private onToastHandler?: (message: string, type?: "info" | "success" | "warning") => void;
  private isManuallyDisconnected = false;
  private tokenRefreshNeeded = false;
  private unauthorizedRecoveryAttempts = 0;
  private recoveryInFlight: Promise<void> | null = null;
  private proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private subRecoveryAttempts: Map<string, number> = new Map();
  private seenEventIds: Set<string> = new Set();
  private static readonly MAX_SEEN_EVENT_IDS = 500;

  constructor(config: CentrifugoConfig = {}) {
    this.config = {
      url: config.url ? resolveWebSocketUrl(config.url) : getDefaultCentrifugoUrl(),
      minReconnectDelay: config.minReconnectDelay ?? DEFAULT_MIN_RECONNECT_DELAY,
      maxReconnectDelay: config.maxReconnectDelay ?? DEFAULT_MAX_RECONNECT_DELAY,
      getToken: config.getToken || fetchRealtimeConnectionToken,
    };
    this.onToastHandler = config.onToast;
  }

  public getClient(): Centrifuge {
    if (!this.client) {
      this.initClient();
    }
    return this.client!;
  }

  public setToastHandler(handler: (message: string, type?: "info" | "success" | "warning") => void) {
    this.onToastHandler = handler;
  }

  private async fetchConnectionToken(forceRefresh = false): Promise<string> {
    const shouldForce = forceRefresh || this.tokenRefreshNeeded;
    this.tokenRefreshNeeded = false;

    if (shouldForce && this.config.getToken === fetchRealtimeConnectionToken) {
      clearRealtimeTokenCache();
    }

    const token = await this.config.getToken!(shouldForce);
    return token;
  }

  private clearProactiveRefreshTimer(): void {
    if (this.proactiveRefreshTimer !== null) {
      clearTimeout(this.proactiveRefreshTimer);
      this.proactiveRefreshTimer = null;
    }
  }

  private scheduleProactiveTokenRefresh(): void {
    this.clearProactiveRefreshTimer();

    if (this.config.getToken !== fetchRealtimeConnectionToken) {
      return;
    }

    const expiresAtMs = getCachedRealtimeTokenExpiresAt();
    if (!expiresAtMs) {
      return;
    }

    const delayMs = Math.max(1000, expiresAtMs - Date.now() - PROACTIVE_REFRESH_BUFFER_MS);
    this.proactiveRefreshTimer = setTimeout(() => {
      void this.refreshProactively();
    }, delayMs);
  }

  private async refreshProactively(): Promise<void> {
    if (this.isManuallyDisconnected || !useAuthStore.getState().accessToken) {
      return;
    }
    try {
      const pair = await fetchRealtimeToken(true);
      this.client?.setToken(pair.connectionToken);
      this.scheduleProactiveTokenRefresh();
    } catch {
      this.tokenRefreshNeeded = true;
    }
  }

  private async recoverFromUnauthorizedDisconnect(): Promise<void> {
    if (this.recoveryInFlight) {
      return this.recoveryInFlight;
    }

    if (
      this.isManuallyDisconnected ||
      !useAuthStore.getState().accessToken ||
      this.unauthorizedRecoveryAttempts >= MAX_AUTH_RECOVERY_ATTEMPTS
    ) {
      return;
    }

    this.unauthorizedRecoveryAttempts += 1;
    this.recoveryInFlight = (async () => {
      try {
        clearRealtimeTokenCache();
        const freshToken = await this.fetchConnectionToken(true);
        if (!freshToken || this.isManuallyDisconnected || !this.client) {
          return;
        }
        this.client.setToken(freshToken);
        this.client.connect();
        this.subscriptions.forEach((sub) => {
          if (sub.state === "unsubscribed") {
            sub.subscribe();
          }
        });
      } catch {
        // Leave client disconnected if backend rejects token renewal permanently.
      } finally {
        this.recoveryInFlight = null;
      }
    })();

    return this.recoveryInFlight;
  }

  private initClient(): Centrifuge {
    const { url, minReconnectDelay, maxReconnectDelay } = this.config;

    this.client = new Centrifuge(url!, {
      minReconnectDelay,
      maxReconnectDelay,
      getToken: async () => this.fetchConnectionToken(false),
    });

    this.client.on("state", (ctx: StateContext) => {
      this.updateStatus(ctx.newState);
    });

    this.client.on("connecting", () => {
      this.updateStatus("connecting");
    });

    this.client.on("connected", () => {
      this.unauthorizedRecoveryAttempts = 0;
      this.updateStatus("connected");
      this.scheduleProactiveTokenRefresh();
    });

    this.client.on("error", (ctx: ErrorContext) => {
      if (isTokenAuthIssue(ctx.error?.code, ctx.error?.message)) {
        this.tokenRefreshNeeded = true;
        clearRealtimeTokenCache();
      }
    });

    this.client.on("disconnected", (ctx: DisconnectedContext) => {
      this.clearProactiveRefreshTimer();
      this.updateStatus("disconnected");

      if (
        !this.isManuallyDisconnected &&
        isTokenAuthIssue(ctx.code, ctx.reason) &&
        useAuthStore.getState().accessToken
      ) {
        this.tokenRefreshNeeded = true;
        void this.recoverFromUnauthorizedDisconnect();
      }
    });

    return this.client;
  }

  private updateStatus(status: CentrifugoStatus) {
    useCentrifugoStore.getState().setStatus(status);
  }

  public connect(): void {
    this.isManuallyDisconnected = false;
    const client = this.getClient();
    client.connect();
  }

  public disconnect(): void {
    this.isManuallyDisconnected = true;
    this.clearProactiveRefreshTimer();
    this.unauthorizedRecoveryAttempts = 0;
    this.subRecoveryAttempts.clear();
    this.seenEventIds.clear();

    if (this.client) {
      this.subscriptions.forEach((sub) => {
        sub.unsubscribe();
        this.client?.removeSubscription(sub);
      });
      this.subscriptions.clear();
      this.client.disconnect();
      this.updateStatus("disconnected");
    }
  }

  public getChannelName(channelOverride?: string): string {
    if (channelOverride) return channelOverride;
    const tenantId = useAuthStore.getState().tenantId;
    return tenantId ? `hotel:${tenantId}:orders` : "orders";
  }

  public getCatalogChannelName(channelOverride?: string): string {
    if (channelOverride) return channelOverride;
    const tenantId = useAuthStore.getState().tenantId;
    return tenantId ? `hotel:${tenantId}:catalog` : "catalog";
  }

  public getKitchenChannelName(channelOverride?: string): string {
    if (channelOverride) return channelOverride;
    const tenantId = useAuthStore.getState().tenantId;
    return tenantId ? `hotel:${tenantId}:kitchen` : "kitchen";
  }

  private getOrCreateSubscription(
    channel: string,
    getToken: (forceRefresh?: boolean) => Promise<string>,
    onPublication: (ctx: PublicationContext) => void,
  ): Subscription {
    const client = this.getClient();
    let sub = this.subscriptions.get(channel) ?? client.getSubscription(channel) ?? undefined;

    if (!sub) {
      let forceSubRefresh = false;
      sub = client.newSubscription(channel, {
        getToken: async () => {
          const force = forceSubRefresh;
          forceSubRefresh = false;
          return getToken(force);
        },
      });
      sub.on("publication", onPublication);
      sub.on("subscribed", () => {
        this.subRecoveryAttempts.set(channel, 0);
      });
      sub.on("error", (ctx: SubscriptionErrorContext) => {
        if (isTokenAuthIssue(ctx.error?.code, ctx.error?.message)) {
          forceSubRefresh = true;
          clearRealtimeTokenCache();
        }
      });
      sub.on("unsubscribed", (ctx: UnsubscribedContext) => {
        if (
          !this.isManuallyDisconnected &&
          isTokenAuthIssue(ctx.code, ctx.reason) &&
          useAuthStore.getState().accessToken
        ) {
          const attempts = this.subRecoveryAttempts.get(channel) ?? 0;
          if (attempts < MAX_AUTH_RECOVERY_ATTEMPTS) {
            this.subRecoveryAttempts.set(channel, attempts + 1);
            forceSubRefresh = true;
            clearRealtimeTokenCache();
            sub?.subscribe();
          }
        }
      });
    }

    this.subscriptions.set(channel, sub);
    if (sub.state === "unsubscribed") {
      sub.subscribe();
    }

    return sub;
  }

  public subscribeToOrders(
    channelOverride?: string,
    onOrder?: (event: OrderCreatedEvent) => void,
  ): Subscription {
    const channel = this.getChannelName(channelOverride);
    return this.getOrCreateSubscription(channel, fetchOrdersSubscriptionToken, (ctx) => {
      this.handleOrderPublication(ctx.data, onOrder);
    });
  }

  public subscribeToCatalog(
    channelOverride?: string,
    onCatalogUpdated?: (event: CatalogUpdatedEvent) => void,
  ): Subscription {
    const channel = this.getCatalogChannelName(channelOverride);
    return this.getOrCreateSubscription(channel, fetchCatalogSubscriptionToken, (ctx) => {
      this.handleCatalogPublication(ctx.data, onCatalogUpdated);
    });
  }

  public subscribeToKitchen(
    channelOverride?: string,
    onKitchenPublication?: (data: unknown) => void,
  ): Subscription {
    const channel = this.getKitchenChannelName(channelOverride);
    return this.getOrCreateSubscription(channel, fetchKitchenSubscriptionToken, (ctx) => {
      onKitchenPublication?.(ctx.data);
    });
  }

  public subscribeToChair(
    channel: string,
    onOrder?: (event: OrderCreatedEvent) => void,
  ): Subscription {
    return this.getOrCreateSubscription(
      channel,
      (forceRefresh) => fetchChairSubscriptionToken(channel, forceRefresh),
      (ctx) => {
        this.handleOrderPublication(ctx.data, onOrder);
      },
    );
  }

  private isDuplicateEvent(eventId?: string): boolean {
    if (!eventId) return false;
    if (this.seenEventIds.has(eventId)) {
      return true;
    }
    if (this.seenEventIds.size >= CentrifugoClientManager.MAX_SEEN_EVENT_IDS) {
      const oldest = this.seenEventIds.values().next().value;
      if (oldest !== undefined) {
        this.seenEventIds.delete(oldest);
      }
    }
    this.seenEventIds.add(eventId);
    return false;
  }

  public handleCatalogPublication(
    data: unknown,
    onCatalogUpdated?: (event: CatalogUpdatedEvent) => void,
  ): CatalogUpdatedEvent | null {
    const envelope = unwrapTenantEnvelope(data);
    if (!envelope) return null;
    if (this.isDuplicateEvent(envelope.eventId)) return null;

    if (envelope.eventType && envelope.eventType.toLowerCase() !== "catalog.updated") {
      return null;
    }

    const event: CatalogUpdatedEvent = {
      eventId: envelope.eventId,
      hotelId: envelope.hotelId,
      type: "catalog.updated",
      payload: envelope.payload,
    };

    onCatalogUpdated?.(event);
    return event;
  }

  public handleOrderPublication(
    data: unknown,
    onOrder?: (event: OrderCreatedEvent) => void,
  ): OrderCreatedEvent | null {
    const envelope = unwrapTenantEnvelope(data);
    if (!envelope) return null;
    if (this.isDuplicateEvent(envelope.eventId)) return null;

    const { raw, payload, eventType } = envelope;
    const rawLower = eventType?.toLowerCase();
    const normalizedTypeAliases: Record<string, string> = {
      order_paid: "order.paid",
      payment_recorded: "payment.recorded",
      order_created: "order.created",
      order_status_changed: "order.status_changed",
      kitchen_status_changed: "kitchen.status_changed",
      order_kitchen_status_changed: "order.kitchen_status_changed",
    };
    const normalizedType = rawLower
      ? normalizedTypeAliases[rawLower] ?? rawLower
      : undefined;
    const isPaymentSettlement =
      normalizedType === "order.paid" || normalizedType === "payment.recorded";

    const orderId = String(
      payload.orderId ?? payload.id ?? raw.orderId ?? raw.id ?? `order-${Date.now()}`,
    );
    const orderNumberRaw = payload.orderNumber ?? raw.orderNumber;
    const orderNumber = orderNumberRaw ? String(orderNumberRaw) : undefined;
    const tableNumberRaw = payload.tableNumber ?? raw.tableNumber;
    const tableNumber =
      tableNumberRaw !== undefined ? (tableNumberRaw as string | number) : undefined;
    const chairCodeRaw = payload.chairCode ?? payload.chair_code ?? raw.chairCode;
    const chairCode =
      typeof chairCodeRaw === "string" && chairCodeRaw.trim()
        ? chairCodeRaw.trim()
        : undefined;
    const cancelledByRaw = payload.cancelledBy ?? raw.cancelledBy;
    const cancelledBy =
      typeof cancelledByRaw === "string" && cancelledByRaw.trim()
        ? cancelledByRaw.trim()
        : undefined;
    const itemsCount =
      typeof payload.itemsCount === "number"
        ? payload.itemsCount
        : typeof payload.itemCount === "number"
          ? payload.itemCount
          : typeof raw.itemsCount === "number"
            ? raw.itemsCount
            : Array.isArray(payload.items)
              ? payload.items.length
              : undefined;

    const rawAmount =
      payload.grandTotal ??
      payload.totalAmount ??
      payload.total ??
      payload.amount ??
      raw.grandTotal ??
      raw.totalAmount ??
      raw.total ??
      0;
    const parsedAmount = Number(rawAmount);
    const totalAmount = Number.isFinite(parsedAmount) ? parsedAmount : 0;

    const createdAt =
      typeof payload.createdAt === "string"
        ? payload.createdAt
        : typeof raw.createdAt === "string"
          ? raw.createdAt
          : new Date().toISOString();

    const rawStatus = payload.status ?? raw.status;
    const status =
      typeof rawStatus === "string"
        ? rawStatus
        : isPaymentSettlement
          ? "PAID"
          : "CREATED";
    const rawKitchenStatus =
      payload.kitchenStatus ?? payload.kitchen_status ?? raw.kitchenStatus ?? raw.kitchen_status;
    const kitchenStatus =
      typeof rawKitchenStatus === "string" ? rawKitchenStatus : undefined;

    const paymentMethodRaw = payload.paymentMethod ?? payload.method;
    const paymentMethod =
      typeof paymentMethodRaw === "string" ? paymentMethodRaw : undefined;
    const reason = typeof payload.reason === "string" ? payload.reason : undefined;

    const event: OrderCreatedEvent = {
      orderId,
      orderNumber,
      tableNumber,
      ...(chairCode ? { chairCode } : {}),
      ...(cancelledBy ? { cancelledBy } : {}),
      itemsCount,
      totalAmount,
      createdAt,
      status,
      ...(kitchenStatus ? { kitchenStatus } : {}),
      ...(normalizedType ? { eventType: normalizedType } : {}),
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(reason ? { reason } : {}),
    };

    // Trigger instant visual toast notification before heavy store/subscriber re-renders
    const displayNum = event.orderNumber || event.orderId.slice(-6);
    const tableInfo = event.tableNumber ? ` (Table ${event.tableNumber})` : "";
    let toastMsg = `New Order #${displayNum}${tableInfo} • ₹${event.totalAmount.toFixed(2)}`;
    let toastType: "info" | "success" | "warning" = "info";

    if (isPaymentSettlement) {
      const methodSuffix = event.paymentMethod ? ` (${event.paymentMethod})` : "";
      toastMsg = `Order #${displayNum} Paid${methodSuffix} • ₹${event.totalAmount.toFixed(2)}`;
      toastType = "success";
    } else if (normalizedType === "order.status_changed") {
      toastMsg = `Order #${displayNum} Status: ${event.status}`;
      toastType = event.status?.toUpperCase() === "CANCELLED" ? "warning" : "info";
    }

    if (this.onToastHandler) {
      this.onToastHandler(toastMsg, toastType);
    }

    // Update global store
    useCentrifugoStore.getState().handleOrderCreated(event);

    // Call custom handler if provided
    onOrder?.(event);

    return event;
  }

  public getConfig(): CentrifugoConfig {
    return { ...this.config };
  }
}

// Global singleton instance for app-wide live order stream
export const centrifugoClient = new CentrifugoClientManager();

/**
 * Tears down active Centrifugo WebSocket connections, clears cached realtime
 * tokens, and resets stored realtime order state on logout/session expiry.
 */
export function teardownCentrifugoSession(): void {
  centrifugoClient.disconnect();
  clearRealtimeTokenCache();
  useCentrifugoStore.getState().clearOrders();
}

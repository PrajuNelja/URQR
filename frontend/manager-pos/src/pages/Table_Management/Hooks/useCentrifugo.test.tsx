// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CentrifugoStatusPill } from "../../../components/Header/CentrifugoStatusPill";
import { apiClient } from "../../../lib/apiClient";
import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import * as catalogStorage from "../../../lib/indexedDB/catalogStorage";
import { useCatalogSync } from "./useCatalogSync";

const { MockCentrifuge, mockClients } = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;

  class MockEventEmitter {
    private listeners = new Map<string, Set<Listener>>();

    on(event: string, fn: Listener) {
      let set = this.listeners.get(event);
      if (!set) {
        set = new Set();
        this.listeners.set(event, set);
      }
      set.add(fn);
      return this;
    }

    off(event: string, fn: Listener) {
      this.listeners.get(event)?.delete(fn);
      return this;
    }

    emit(event: string, ...args: unknown[]) {
      this.listeners.get(event)?.forEach((fn) => fn(...args));
      return true;
    }
  }

  class MockSubscription extends MockEventEmitter {
    channel: string;
    state: "unsubscribed" | "subscribing" | "subscribed" = "unsubscribed";
    options: { getToken?: () => Promise<string> };
    subscribeCalls = 0;
    unsubscribeCalls = 0;

    constructor(channel: string, options: { getToken?: () => Promise<string> } = {}) {
      super();
      this.channel = channel;
      this.options = options;
    }

    subscribe() {
      this.subscribeCalls += 1;
      this.state = "subscribed";
      this.emit("subscribed", { channel: this.channel });
    }

    unsubscribe() {
      this.unsubscribeCalls += 1;
      this.state = "unsubscribed";
    }

    emitPublication(data: unknown) {
      this.emit("publication", { channel: this.channel, data });
    }
  }

  class MockUnauthorizedError extends Error {}

  const clients: MockCentrifuge[] = [];

  class MockCentrifuge extends MockEventEmitter {
    static UnauthorizedError = MockUnauthorizedError;
    endpoint: string;
    options: {
      minReconnectDelay?: number;
      maxReconnectDelay?: number;
      getToken?: (ctx: unknown) => Promise<string>;
    };
    state: "disconnected" | "connecting" | "connected" = "disconnected";
    token = "";
    subs = new Map<string, MockSubscription>();
    connectCalls = 0;
    disconnectCalls = 0;

    constructor(
      endpoint: string,
      options: {
        minReconnectDelay?: number;
        maxReconnectDelay?: number;
        getToken?: (ctx: unknown) => Promise<string>;
      } = {},
    ) {
      super();
      this.endpoint = endpoint;
      this.options = options;
      clients.push(this);
    }

    newSubscription(channel: string, options: { getToken?: () => Promise<string> } = {}) {
      if (this.subs.has(channel)) {
        throw new Error(`Subscription to the channel ${channel} already exists`);
      }
      const sub = new MockSubscription(channel, options);
      this.subs.set(channel, sub);
      return sub;
    }

    getSubscription(channel: string) {
      return this.subs.get(channel) ?? null;
    }

    removeSubscription(sub: MockSubscription | null) {
      if (sub) {
        this.subs.delete(sub.channel);
      }
    }

    setToken(token: string) {
      this.token = token;
    }

    connect() {
      this.connectCalls += 1;
      this.state = "connecting";
      this.emit("state", { newState: "connecting", oldState: "disconnected" });
      this.emit("connecting", { code: 0, reason: "connect called" });
    }

    disconnect() {
      this.disconnectCalls += 1;
      const prev = this.state;
      this.state = "disconnected";
      this.emit("state", { newState: "disconnected", oldState: prev });
      this.emit("disconnected", { code: 0, reason: "disconnect called" });
    }

    simulateConnected() {
      const prev = this.state;
      this.state = "connected";
      this.emit("state", { newState: "connected", oldState: prev });
      this.emit("connected", { client: "client-1", transport: "websocket" });
    }

    simulateServerDisconnect(code: number, reason: string) {
      const prev = this.state;
      this.state = "disconnected";
      this.emit("state", { newState: "disconnected", oldState: prev });
      this.emit("disconnected", { code, reason });
    }

    simulateReconnecting(code = 1, reason = "transport closed") {
      const prev = this.state;
      this.state = "connecting";
      this.emit("state", { newState: "connecting", oldState: prev });
      this.emit("connecting", { code, reason });
    }
  }

  return { MockCentrifuge, mockClients: clients };
});

type MockCentrifugeInstance = InstanceType<typeof MockCentrifuge>;
type MockSubscription = MockCentrifugeInstance["subs"] extends Map<string, infer S> ? S : never;

vi.mock("centrifuge", () => ({
  Centrifuge: MockCentrifuge,
}));

import {
  centrifugoClient,
  CentrifugoClientManager,
  teardownCentrifugoSession,
} from "../../../lib/centrifugo/centrifugoClient";
import {
  clearRealtimeTokenCache,
  fetchRealtimeConnectionToken,
} from "../../../lib/centrifugo/realtimeTokenApi";
import { useCentrifugo } from "./useCentrifugo";

function createTestContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  }

  return { queryClient, Wrapper };
}

describe("Day 10 Morning Task 5: useCentrifugo, token refresh, and catalog.updated handler", () => {
  beforeEach(() => {
    mockClients.length = 0;
    clearRealtimeTokenCache();
    useCentrifugoStore.getState().clearOrders();
    useCentrifugoStore.getState().setStatus("disconnected");
    useAuthStore.getState().clearAuth();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearRealtimeTokenCache();
    useAuthStore.getState().clearAuth();
  });

  it("does not connect when unauthenticated, and subscribes to hotel-scoped orders and catalog channels when authenticated", () => {
    const { Wrapper } = createTestContext();

    const { result, rerender, unmount } = renderHook(() => useCentrifugo(), {
      wrapper: Wrapper,
    });

    expect(mockClients).toHaveLength(0);
    expect(result.current.ordersChannel).toBeNull();
    expect(result.current.catalogChannel).toBeNull();

    act(() => {
      useAuthStore.setState({
        accessToken: "pos-jwt-1",
        tenantId: "HTLGRA0001",
        user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
      });
    });
    rerender();

    expect(mockClients).toHaveLength(1);
    const client = mockClients[0];
    expect(client.connectCalls).toBe(1);
    expect(result.current.ordersChannel).toBe("hotel:HTLGRA0001:orders");
    expect(result.current.catalogChannel).toBe("hotel:HTLGRA0001:catalog");
    expect(client.subs.has("hotel:HTLGRA0001:orders")).toBe(true);
    expect(client.subs.has("hotel:HTLGRA0001:catalog")).toBe(true);

    unmount();
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(client.subs.size).toBe(0);
  });

  it("fetches fresh realtime tokens before expiry and recovers cleanly from 401 disconnects without dropping subscriptions", async () => {
    vi.useFakeTimers();
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const firstExpiry = new Date(Date.now() + 120_000).toISOString();
    const refreshedExpiry = new Date(Date.now() + 300_000).toISOString();
    const post401Expiry = new Date(Date.now() + 300_000).toISOString();

    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-1",
          subscriptionToken: "orders-sub-1",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-sub-1",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: firstExpiry,
        },
      })
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-proactive-2",
          subscriptionToken: "orders-sub-2",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-sub-2",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: refreshedExpiry,
        },
      })
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-401-recovered-3",
          subscriptionToken: "orders-sub-3",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-sub-3",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: post401Expiry,
        },
      });

    const manager = new CentrifugoClientManager();
    const ordersSub = manager.subscribeToOrders() as unknown as MockSubscription;
    const catalogSub = manager.subscribeToCatalog() as unknown as MockSubscription;
    manager.connect();

    const client = mockClients[0];
    const initialConnToken = await client.options.getToken?.({});
    const initialOrdersToken = await ordersSub.options.getToken?.();
    expect(initialConnToken).toBe("conn-1");
    expect(initialOrdersToken).toBe("orders-sub-1");
    expect(getSpy).toHaveBeenCalledTimes(1);

    // Connect triggers proactive refresh timer (35s before expiresAt = 85s)
    act(() => {
      client.simulateConnected();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(85_500);
    });

    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(client.token).toBe("conn-proactive-2");
    expect(await catalogSub.options.getToken?.()).toBe("catalog-sub-2");

    // Simulate server 401 disconnect -> should force refresh and reconnect without dropping subs
    ordersSub.unsubscribe();
    catalogSub.unsubscribe();
    await act(async () => {
      client.simulateServerDisconnect(401, "unauthorized");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getSpy).toHaveBeenCalledTimes(3);
    expect(client.token).toBe("conn-401-recovered-3");
    expect(client.connectCalls).toBe(2);
    expect(ordersSub.state).toBe("subscribed");
    expect(catalogSub.state).toBe("subscribed");
  });

  it("refreshes subscription token when channel receives 109 expired error", async () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-1",
          subscriptionToken: "orders-sub-1",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-sub-1",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        },
      })
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-2",
          subscriptionToken: "orders-sub-fresh",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-sub-fresh",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        },
      });

    const manager = new CentrifugoClientManager();
    const catalogSub = manager.subscribeToCatalog() as unknown as MockSubscription;
    expect(await catalogSub.options.getToken?.()).toBe("catalog-sub-1");

    act(() => {
      catalogSub.emit("error", {
        channel: "hotel:HTLGRA0001:catalog",
        type: "subscribe",
        error: { code: 109, message: "token expired" },
      });
    });

    const refreshedToken = await catalogSub.options.getToken?.();
    expect(refreshedToken).toBe("catalog-sub-fresh");
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it("triggers useCatalogSync refetch on catalog.updated publication and ignores other hotels or unrelated events", async () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const clearCatalogSpy = vi
      .spyOn(catalogStorage, "clearCatalog")
      .mockResolvedValue(undefined);
    vi.spyOn(catalogStorage, "saveCatalog").mockResolvedValue(undefined);

    let fetchCount = 0;
    const fetchMock = vi.fn().mockImplementation(async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => [
          {
            id: "ITEM-1",
            name: "Masala Dosa",
            categoryName: "South Meals",
            price: fetchCount === 1 ? 80 : 95,
            available: true,
          },
        ],
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const onCatalogUpdated = vi.fn();
    const { Wrapper } = createTestContext();

    const { result } = renderHook(
      () => ({
        catalog: useCatalogSync(),
        realtime: useCentrifugo({ onCatalogUpdated }),
      }),
      { wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current.catalog.data?.[0]?.price).toBe(80));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const activeClient = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    const catalogSub = activeClient.subs.get("hotel:HTLGRA0001:catalog")!;

    // Different hotel event should be ignored
    act(() => {
      catalogSub.emitPublication({
        eventId: "evt-other",
        hotelId: "OTHER_HOTEL",
        type: "catalog.updated",
        payload: { itemId: "ITEM-1" },
      });
    });
    expect(onCatalogUpdated).not.toHaveBeenCalled();

    // Non-catalog.updated event should be ignored
    act(() => {
      catalogSub.emitPublication({
        eventId: "evt-ping",
        hotelId: "HTLGRA0001",
        type: "system.ping",
        payload: {},
      });
    });
    expect(onCatalogUpdated).not.toHaveBeenCalled();

    // Valid catalog.updated event clears IndexedDB and refetches active catalog
    act(() => {
      catalogSub.emitPublication({
        eventId: "evt-1",
        hotelId: "HTLGRA0001",
        type: "catalog.updated",
        payload: { itemId: "ITEM-1", operation: "MENU_ITEM_UPDATED" },
      });
    });

    await waitFor(() => expect(result.current.catalog.data?.[0]?.price).toBe(95));
    expect(clearCatalogSpy).toHaveBeenCalledWith(expect.stringContaining("HTLGRA0001"));
    expect(onCatalogUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "evt-1",
        hotelId: "HTLGRA0001",
        type: "catalog.updated",
      }),
    );
  });

  it("updates CentrifugoStatusPill across connected, reconnecting, and disconnected WebSocket transitions", () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const { Wrapper } = createTestContext();
    renderHook(() => useCentrifugo(), { wrapper: Wrapper });
    render(<CentrifugoStatusPill />);

    const client = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    const pill = screen.getByRole("status");

    // Connecting on initial connect()
    expect(pill.getAttribute("data-status")).toBe("connecting");
    expect(screen.getByText("Reconnecting")).toBeDefined();

    // Connected
    act(() => {
      client.simulateConnected();
    });
    expect(pill.getAttribute("data-status")).toBe("connected");
    expect(pill.getAttribute("data-tone")).toBe("ready");
    expect(screen.getByText("Live Sync")).toBeDefined();

    // Reconnecting during Centrifugo restart / network drop
    act(() => {
      client.simulateReconnecting();
    });
    expect(pill.getAttribute("data-status")).toBe("connecting");
    expect(pill.getAttribute("data-tone")).toBe("warning");
    expect(screen.getByText("Reconnecting")).toBeDefined();

    // Recovered
    act(() => {
      client.simulateConnected();
    });
    expect(pill.getAttribute("data-status")).toBe("connected");
    expect(screen.getByText("Live Sync")).toBeDefined();

    // Disconnected on logout
    act(() => {
      useAuthStore.getState().clearAuth();
    });
    expect(pill.getAttribute("data-status")).toBe("disconnected");
    expect(pill.getAttribute("data-tone")).toBe("disconnected");
    expect(screen.getByText("Sync Disconnected")).toBeDefined();
  });

  it("throws UnauthorizedError on 401/403 token errors and retryable Error on transient 503 failures", async () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
    });

    vi.spyOn(apiClient, "get")
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 401 },
      })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 503 },
      });

    await expect(fetchRealtimeConnectionToken(true)).rejects.toBeInstanceOf(
      MockCentrifuge.UnauthorizedError,
    );

    const transientErr = await fetchRealtimeConnectionToken(true).catch((err: unknown) => err);
    expect(transientErr).toBeInstanceOf(Error);
    expect(transientErr).not.toBeInstanceOf(MockCentrifuge.UnauthorizedError);
  });

  it("tears down WebSocket subscriptions and clears centrifugoStore on logout", () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const { Wrapper } = createTestContext();
    renderHook(() => useCentrifugo(), { wrapper: Wrapper });

    const client = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    act(() => {
      client.simulateConnected();
      centrifugoClient.handleOrderPublication({
        orderId: "ord-101",
        orderNumber: "101",
        totalAmount: 250,
      });
    });

    expect(useCentrifugoStore.getState().status).toBe("connected");
    expect(useCentrifugoStore.getState().orders).toHaveLength(1);
    expect(useCentrifugoStore.getState().unreadCount).toBe(1);
    expect(client.subs.size).toBe(2);

    act(() => {
      teardownCentrifugoSession();
      useAuthStore.getState().clearAuth();
    });

    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(client.subs.size).toBe(0);
    expect(useCentrifugoStore.getState().status).toBe("disconnected");
    expect(useCentrifugoStore.getState().orders).toEqual([]);
    expect(useCentrifugoStore.getState().lastOrder).toBeNull();
    expect(useCentrifugoStore.getState().unreadCount).toBe(0);
  });

  it("shares a single Centrifuge connection across multiple useCentrifugo consumers and dispatches order.paid & order.status_changed", () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const onOrderPaid = vi.fn();
    const onOrderStatusChanged = vi.fn();
    const { Wrapper } = createTestContext();

    const layoutHook = renderHook(() => useCentrifugo(), { wrapper: Wrapper });
    const billingHook = renderHook(
      () => useCentrifugo({ onOrderPaid }),
      { wrapper: Wrapper },
    );
    const dashboardHook = renderHook(
      () => useCentrifugo({ onOrderStatusChanged }),
      { wrapper: Wrapper },
    );

    const client = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    const connectCallsBefore = client.connectCalls;
    const disconnectCallsBefore = client.disconnectCalls;
    expect(client.subs.size).toBe(2);

    const ordersSub = client.subs.get("hotel:HTLGRA0001:orders")!;

    // Emit backend-wrapped order.paid event
    act(() => {
      ordersSub.emitPublication({
        eventId: "evt-paid-1",
        hotelId: "HTLGRA0001",
        type: "order.paid",
        payload: {
          orderId: "ORD-501",
          orderNumber: "1051",
          grandTotal: 420.5,
          paymentMethod: "UPI",
        },
      });
    });

    expect(onOrderPaid).toHaveBeenCalledTimes(1);
    expect(onOrderPaid).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "ORD-501",
        orderNumber: "1051",
        totalAmount: 420.5,
        status: "PAID",
        paymentMethod: "UPI",
        eventType: "order.paid",
      }),
    );
    expect(useCentrifugoStore.getState().lastOrderPaid?.orderId).toBe("ORD-501");

    // Emit backend-wrapped order.status_changed (cancelled) event
    act(() => {
      ordersSub.emitPublication({
        eventId: "evt-cancel-1",
        hotelId: "HTLGRA0001",
        type: "order.status_changed",
        payload: {
          orderId: "ORD-501",
          status: "CANCELLED",
          reason: "Customer changed mind",
        },
      });
    });

    expect(onOrderStatusChanged).toHaveBeenCalledTimes(1);
    expect(onOrderStatusChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "ORD-501",
        status: "CANCELLED",
        reason: "Customer changed mind",
        eventType: "order.status_changed",
      }),
    );
    expect(useCentrifugoStore.getState().lastOrderStatusChange?.status).toBe("CANCELLED");

    // Unmounting Dashboard or Billing must NOT disconnect shared socket while PosLayout stays mounted
    dashboardHook.unmount();
    billingHook.unmount();
    expect(client.disconnectCalls).toBe(disconnectCallsBefore);
    expect(client.connectCalls).toBe(connectCallsBefore);

    // Unmounting final consumer cleanly disconnects shared socket
    layoutHook.unmount();
    expect(client.disconnectCalls).toBe(disconnectCallsBefore + 1);
  });

  it("reconnects with exponential backoff and keeps hotel subscriptions active across a Centrifugo restart", () => {
    useAuthStore.setState({
      accessToken: "pos-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Vennela", role: "MANAGER" },
    });

    const onCatalogUpdated = vi.fn();
    const onOrder = vi.fn();
    const { Wrapper } = createTestContext();

    renderHook(() => useCentrifugo({ onCatalogUpdated, onOrder }), {
      wrapper: Wrapper,
    });

    const client = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    expect(client.options.minReconnectDelay).toBe(1000);
    expect(client.options.maxReconnectDelay).toBe(10000);

    act(() => {
      client.simulateConnected();
    });
    expect(useCentrifugoStore.getState().status).toBe("connected");

    // Simulate container restart transport drop -> client enters reconnecting state
    act(() => {
      client.simulateReconnecting(1, "transport closed");
    });
    expect(useCentrifugoStore.getState().status).toBe("connecting");

    // Container comes back online -> client reconnects and existing subscriptions deliver events
    act(() => {
      client.simulateConnected();
    });
    expect(useCentrifugoStore.getState().status).toBe("connected");

    const catalogSub = client.subs.get("hotel:HTLGRA0001:catalog")!;
    const ordersSub = client.subs.get("hotel:HTLGRA0001:orders")!;
    expect(catalogSub.state).toBe("subscribed");
    expect(ordersSub.state).toBe("subscribed");

    act(() => {
      catalogSub.emitPublication({
        eventId: "evt-post-restart",
        hotelId: "HTLGRA0001",
        type: "catalog.updated",
        payload: { itemId: "ITEM-1", operation: "MENU_ITEM_UPDATED" },
      });
    });
    expect(onCatalogUpdated).toHaveBeenCalledTimes(1);
  });

  it("subscribes COOK only to kitchen channel and resets subscriptions when switching MANAGER to COOK on the same hotel", () => {
    useAuthStore.setState({
      accessToken: "mgr-jwt-1",
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Manager", role: "MANAGER" },
    });

    const { Wrapper } = createTestContext();
    const { result, rerender, unmount } = renderHook(() => useCentrifugo(), {
      wrapper: Wrapper,
    });

    expect(result.current.ordersChannel).toBe("hotel:HTLGRA0001:orders");
    expect(result.current.catalogChannel).toBe("hotel:HTLGRA0001:catalog");
    expect(result.current.kitchenChannel).toBeNull();
    const firstClient = centrifugoClient.getClient() as unknown as MockCentrifugeInstance;
    expect(firstClient.subs.has("hotel:HTLGRA0001:orders")).toBe(true);
    expect(firstClient.subs.has("hotel:HTLGRA0001:catalog")).toBe(true);
    expect(firstClient.subs.has("hotel:HTLGRA0001:kitchen")).toBe(false);

    // Switch to COOK in the same hotel -> must tear down orders and subscribe to kitchen + catalog
    act(() => {
      useAuthStore.setState({
        accessToken: "cook-jwt-2",
        tenantId: "HTLGRA0001",
        user: { id: "cook-1", name: "Chef", role: "COOK" },
      });
    });
    rerender();

    expect(firstClient.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(result.current.ordersChannel).toBeNull();
    expect(result.current.catalogChannel).toBe("hotel:HTLGRA0001:catalog");
    expect(result.current.kitchenChannel).toBe("hotel:HTLGRA0001:kitchen");
    expect(firstClient.subs.has("hotel:HTLGRA0001:kitchen")).toBe(true);
    expect(firstClient.subs.has("hotel:HTLGRA0001:orders")).toBe(false);
    expect(firstClient.subs.has("hotel:HTLGRA0001:catalog")).toBe(true);

    unmount();
  });
});

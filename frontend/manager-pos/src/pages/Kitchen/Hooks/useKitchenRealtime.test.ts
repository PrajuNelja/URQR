// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { PublicationContext } from "centrifuge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import {
  useKitchenRealtime,
  type KitchenCentrifugeLikeClient,
  type KitchenChannelSubscription,
} from "./useKitchenRealtime";

function createMockClient() {
  const subs = new Map<
    string,
    {
      sub: KitchenChannelSubscription;
      listeners: Set<(ctx: PublicationContext) => void>;
    }
  >();

  const client: KitchenCentrifugeLikeClient = {
    getSubscription: (channel) => subs.get(channel)?.sub ?? null,
    newSubscription: (channel) => {
      const listeners = new Set<(ctx: PublicationContext) => void>();
      const sub: KitchenChannelSubscription = {
        state: "unsubscribed",
        on: (_event, cb) => {
          listeners.add(cb);
        },
        off: (_event, cb) => {
          listeners.delete(cb);
        },
        subscribe: vi.fn(() => {
          sub.state = "subscribed";
        }),
        unsubscribe: vi.fn(() => {
          sub.state = "unsubscribed";
        }),
      };
      subs.set(channel, { sub, listeners });
      return sub;
    },
    removeSubscription: vi.fn((sub) => {
      for (const [key, entry] of subs.entries()) {
        if (entry.sub === sub) {
          subs.delete(key);
        }
      }
    }),
  };

  const emit = (channel: string, data: unknown) => {
    const entry = subs.get(channel);
    if (!entry) return;
    const ctx = { data } as PublicationContext;
    entry.listeners.forEach((cb) => cb(ctx));
  };

  return { client, subs, emit };
}

describe("useKitchenRealtime", () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: "jwt-cook-token",
      tenantId: "HTLGRA0001",
      user: {
        id: "STF-1",
        name: "cook@hotel.test",
        role: "COOK",
      },
    });
    useCentrifugoStore.setState({ status: "connected" });
  });

  afterEach(() => {
    useAuthStore.getState().clearAuth();
    useCentrifugoStore.getState().clearOrders();
    useCentrifugoStore.setState({ status: "disconnected" });
    vi.restoreAllMocks();
  });

  it("subscribes to hotel:{hotelId}:kitchen & orders, deduplicates eventId, and routes cancel alerts", () => {
    const { client, subs, emit } = createMockClient();
    const onKitchenEvent = vi.fn();
    const onOrderCancelled = vi.fn();

    const { result, unmount } = renderHook(() =>
      useKitchenRealtime({
        clientOverride: client,
        getKitchenToken: async () => "kitchen-sub-token",
        onKitchenEvent,
        onOrderCancelled,
      }),
    );

    expect(result.current.kitchenChannel).toBe("hotel:HTLGRA0001:kitchen");
    expect(result.current.ordersChannel).toBe("hotel:HTLGRA0001:orders");
    expect(subs.has("hotel:HTLGRA0001:kitchen")).toBe(true);
    expect(subs.has("hotel:HTLGRA0001:orders")).toBe(true);

    // 1. Kitchen status change delivered twice across channels with same eventId -> processed once
    act(() => {
      emit("hotel:HTLGRA0001:kitchen", {
        eventId: "evt-101",
        hotelId: "HTLGRA0001",
        type: "order.kitchen_status_changed",
        payload: {
          orderId: "ord-1",
          orderNumber: "ORD-1001",
          kitchenStatus: "PREPARING",
        },
      });
      emit("hotel:HTLGRA0001:orders", {
        eventId: "evt-101",
        hotelId: "HTLGRA0001",
        type: "order.kitchen_status_changed",
        payload: {
          orderId: "ord-1",
          orderNumber: "ORD-1001",
          kitchenStatus: "PREPARING",
        },
      });
    });

    expect(onKitchenEvent).toHaveBeenCalledTimes(1);
    expect(onKitchenEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "evt-101",
        orderId: "ord-1",
        kitchenStatus: "PREPARING",
      }),
    );

    // 2. Cross-tenant event is ignored
    act(() => {
      emit("hotel:HTLGRA0001:kitchen", {
        eventId: "evt-other",
        hotelId: "HTLOTHER99",
        type: "order.kitchen_status_changed",
        payload: { orderId: "ord-x", kitchenStatus: "READY" },
      });
    });
    expect(onKitchenEvent).toHaveBeenCalledTimes(1);

    // 3. Mid-prep cancellation triggers onOrderCancelled
    act(() => {
      emit("hotel:HTLGRA0001:orders", {
        eventId: "evt-cancel-1",
        hotelId: "HTLGRA0001",
        type: "order.status_changed",
        payload: {
          orderId: "ord-1",
          orderNumber: "ORD-1001",
          status: "CANCELLED",
          reason: "Guest left",
        },
      });
    });

    expect(onOrderCancelled).toHaveBeenCalledTimes(1);
    expect(onOrderCancelled).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "ord-1",
        orderNumber: "ORD-1001",
        reason: "Guest left",
      }),
    );

    // 4. Backend wire events: kitchen.status_changed & kitchen.order_cancelled
    act(() => {
      emit("hotel:HTLGRA0001:kitchen", {
        eventId: "evt-be-status",
        hotelId: "HTLGRA0001",
        type: "kitchen.status_changed",
        payload: {
          orderId: "ord-2",
          orderNumber: "ORD-1002",
          kitchenStatus: "READY",
        },
      });
      emit("hotel:HTLGRA0001:kitchen", {
        eventId: "evt-be-cancel",
        hotelId: "HTLGRA0001",
        type: "kitchen.order_cancelled",
        payload: {
          orderId: "ord-2",
          orderNumber: "ORD-1002",
          reason: "Kitchen out of stock",
        },
      });
    });

    expect(onKitchenEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "evt-be-status",
        eventType: "kitchen.status_changed",
        kitchenStatus: "READY",
      }),
    );
    expect(onOrderCancelled).toHaveBeenCalledTimes(2);

    unmount();
    expect(subs.size).toBe(0);
  });

  it("triggers onReconnect when Centrifugo status transitions from disconnected to connected", () => {
    const { client } = createMockClient();
    const onReconnect = vi.fn();

    useCentrifugoStore.setState({ status: "disconnected" });

    renderHook(() =>
      useKitchenRealtime({
        clientOverride: client,
        getKitchenToken: async () => "kitchen-sub-token",
        onReconnect,
      }),
    );

    expect(onReconnect).not.toHaveBeenCalled();

    act(() => {
      useCentrifugoStore.setState({ status: "connecting" });
    });
    expect(onReconnect).not.toHaveBeenCalled();

    act(() => {
      useCentrifugoStore.setState({ status: "connected" });
    });
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});

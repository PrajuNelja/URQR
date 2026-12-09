import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../apiClient";
import { useAuthStore } from "../authStore";
import {
  clearRealtimeTokenCache,
  fetchCatalogSubscriptionToken,
  fetchKitchenSubscriptionToken,
  fetchOrdersSubscriptionToken,
  fetchRealtimeConnectionToken,
  fetchRealtimeToken,
} from "./realtimeTokenApi";

describe("realtimeTokenApi", () => {
  beforeEach(() => {
    clearRealtimeTokenCache();
    useAuthStore.setState({ accessToken: "pos-jwt-1" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearRealtimeTokenCache();
    useAuthStore.setState({ accessToken: null });
  });

  it("fetches GET /api/v1/realtime/token and reuses cached tokens within 300s TTL", async () => {
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    const getSpy = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: {
        connectionToken: "conn-1",
        subscriptionToken: "orders-sub-1",
        channel: "hotel:HTLGRA0001:orders",
        catalogSubscriptionToken: "catalog-sub-1",
        catalogChannel: "hotel:HTLGRA0001:catalog",
        expiresAt,
      },
    });

    const conn = await fetchRealtimeConnectionToken();
    const ordersSub = await fetchOrdersSubscriptionToken();
    const catalogSub = await fetchCatalogSubscriptionToken();

    expect(conn).toBe("conn-1");
    expect(ordersSub).toBe("orders-sub-1");
    expect(catalogSub).toBe("catalog-sub-1");
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith("/realtime/token");
  });

  it("renews tokens automatically when within 30s of expiresAt", async () => {
    const nearExpiry = new Date(Date.now() + 10_000).toISOString();
    const freshExpiry = new Date(Date.now() + 300_000).toISOString();
    const getSpy = vi
      .spyOn(apiClient, "get")
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-old",
          subscriptionToken: "orders-old",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-old",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: nearExpiry,
        },
      })
      .mockResolvedValueOnce({
        data: {
          connectionToken: "conn-new",
          subscriptionToken: "orders-new",
          channel: "hotel:HTLGRA0001:orders",
          catalogSubscriptionToken: "catalog-new",
          catalogChannel: "hotel:HTLGRA0001:catalog",
          expiresAt: freshExpiry,
        },
      });

    const first = await fetchRealtimeToken();
    const second = await fetchRealtimeToken();

    expect(first.connectionToken).toBe("conn-old");
    expect(second.connectionToken).toBe("conn-new");
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it("extracts kitchenSubscriptionToken for COOK sessions where orders/catalog tokens are null", async () => {
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: {
        connectionToken: "conn-cook",
        subscriptionToken: null,
        channel: null,
        catalogSubscriptionToken: null,
        catalogChannel: null,
        kitchenSubscriptionToken: "kitchen-sub-1",
        kitchenChannel: "hotel:HTLGRA0001:kitchen",
        expiresAt,
      },
    });

    expect(await fetchKitchenSubscriptionToken()).toBe("kitchen-sub-1");
    expect(await fetchOrdersSubscriptionToken()).toBe("");
    expect(await fetchCatalogSubscriptionToken()).toBe("");
  });
});

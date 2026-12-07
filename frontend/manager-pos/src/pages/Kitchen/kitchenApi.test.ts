// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { KitchenStatus } from "@urqr/types";

import { handlers, mockKitchenOrders, resetMockKitchenOrders } from "../../mocks/handlers";
import {
  KitchenApiError,
  fetchKitchenOrders,
  isKitchenApiError,
  mapKitchenApiError,
  updateKitchenStatus,
} from "./kitchenApi";

function encodeFakeJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: "none", typ: "JWT" }));
  const payload = btoa(JSON.stringify({ sub: "usr-1", role, tenant_id: "HTLGRA0001" }));
  return `${header}.${payload}.sig`;
}

describe("Phase 2: kitchenApi + MSW /api/v1/kitchen/** handlers", () => {
  const server = setupServer(...handlers);

  beforeAll(() => {
    server.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetMockKitchenOrders();
    localStorage.clear();
    localStorage.setItem("tenant_id", "HTLGRA0001");
    localStorage.setItem("access_token", encodeFakeJwt("ROLE_COOK"));
  });

  afterEach(() => {
    server.resetHandlers();
    localStorage.clear();
  });

  afterAll(() => {
    server.close();
  });

  it("fetches and Zod-validates active kitchen orders from GET /api/v1/kitchen/orders", async () => {
    const orders = await fetchKitchenOrders();

    expect(orders).toHaveLength(mockKitchenOrders.length);
    expect(orders[0]).toMatchObject({
      id: "ORDGRA202612070001",
      orderNumber: "ORD-2001",
      kitchenStatus: "QUEUED",
      tableLabel: "Table 4",
      urgent: true,
    });
    expect(orders[0]?.items[0]?.addons).toEqual(["Extra Chutney", "Ghee Roast"]);
  });

  it("transitions an order through QUEUED -> PREPARING -> READY -> SERVED via PATCH /api/v1/kitchen/orders/{id}/status", async () => {
    const id = "ORDGRA202612070001";

    const preparing = await updateKitchenStatus(id, "PREPARING");
    expect(preparing.kitchenStatus).toBe("PREPARING");
    expect(preparing.kitchenUpdatedAt).toBeTruthy();

    const ready = await updateKitchenStatus(id, "READY");
    expect(ready.kitchenStatus).toBe("READY");

    const served = await updateKitchenStatus(id, "SERVED");
    expect(served.kitchenStatus).toBe("SERVED");

    const refreshed = await fetchKitchenOrders();
    expect(refreshed.find((t) => t.id === id)?.kitchenStatus).toBe("SERVED");
  });

  it("maps 409 CONFLICT responses to a typed KitchenApiError with code CONFLICT", async () => {
    // Invalid skip transition (QUEUED -> READY) triggers 409 CONFLICT in MSW handler
    let caught: unknown;
    try {
      await updateKitchenStatus("ORDGRA202612070001", "READY");
    } catch (error) {
      caught = error;
    }

    expect(isKitchenApiError(caught)).toBe(true);
    expect(caught).toBeInstanceOf(KitchenApiError);
    expect(caught).toMatchObject({
      code: "CONFLICT",
      status: 409,
      serverCode: "CONFLICT",
    });
    expect((caught as KitchenApiError).message).toContain("Cannot transition order ORD-2001");

    // Dedicated conflict fixture ID also maps to 409 CONFLICT
    await expect(updateKitchenStatus("ORD-CONFLICT", "PREPARING")).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });
  });

  it("maps 403 FORBIDDEN responses for unauthorized roles to a typed KitchenApiError", async () => {
    localStorage.setItem("access_token", encodeFakeJwt("ROLE_CASHIER"));

    await expect(fetchKitchenOrders()).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
      serverCode: "FORBIDDEN",
    });

    await expect(
      updateKitchenStatus("ORDGRA202612070001", "PREPARING"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
      serverCode: "FORBIDDEN",
    });
  });

  it("maps 404 NOT_FOUND responses when the ticket does not exist", async () => {
    await expect(updateKitchenStatus("ORD-MISSING", "PREPARING")).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
      serverCode: "NOT_FOUND",
    });
  });

  it("rejects malformed API responses with VALIDATION_ERROR via Zod schemas", async () => {
    server.use(
      http.get("*/api/v1/kitchen/orders", () =>
        HttpResponse.json([
          {
            id: "ORD-BAD",
            orderNumber: "ORD-BAD",
            kitchenStatus: "OPEN",
            items: [],
            createdAt: "2026-12-07T06:00:00Z",
          },
        ]),
      ),
    );

    await expect(fetchKitchenOrders()).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    server.use(
      http.patch("*/api/v1/kitchen/orders/:id/status", () =>
        HttpResponse.json({
          id: "ORDGRA202612070001",
          orderNumber: "ORD-2001",
          kitchenStatus: "PREPARING",
          items: [{ name: "Masala Dosa", quantity: 0 }],
          createdAt: "2026-12-07T06:00:00Z",
        }),
      ),
    );

    await expect(
      updateKitchenStatus("ORDGRA202612070001", "PREPARING"),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("rejects empty order id or invalid kitchenStatus before issuing network requests", async () => {
    await expect(updateKitchenStatus("   ", "PREPARING")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Kitchen order id is required.",
    });

    await expect(
      updateKitchenStatus("ORDGRA202612070001", "OPEN" as KitchenStatus),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("maps network failures, alternative error payload keys, and preserves KitchenApiError instances", async () => {
    server.use(
      http.get("*/api/v1/kitchen/orders", () => HttpResponse.error()),
    );

    await expect(fetchKitchenOrders()).rejects.toMatchObject({
      code: "NETWORK_ERROR",
    });

    const mappedDetail = mapKitchenApiError({
      response: { status: 409, data: { detail: "Already served", requestId: "req-42" } },
    });
    expect(mappedDetail).toMatchObject({
      code: "CONFLICT",
      status: 409,
      message: "Already served",
      requestId: "req-42",
    });
    expect(mapKitchenApiError(mappedDetail)).toBe(mappedDetail);
    expect(isKitchenApiError(new Error("other"))).toBe(false);
  });
});

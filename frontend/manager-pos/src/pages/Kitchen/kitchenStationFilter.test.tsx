// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { useAuthStore } from "../../lib/authStore";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import { handlers, mockKitchenOrders, resetMockKitchenOrders } from "../../mocks/handlers";
import { KITCHEN_STATION_STORAGE_KEY } from "./Hooks/useKitchenBoard";
import { KitchenBoardPage } from "./KitchenBoardPage";

function encodeFakeJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: "none", typ: "JWT" }));
  const payload = btoa(JSON.stringify({ sub: "usr-cook", role, tenant_id: "HTLGRA0001" }));
  return `${header}.${payload}.sig`;
}

describe("V2: Kitchen station filter & ?station= API integration", () => {
  const server = setupServer(...handlers);

  beforeAll(() => {
    server.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetMockKitchenOrders();
    localStorage.clear();
    useAuthStore.setState({
      accessToken: encodeFakeJwt("ROLE_COOK"),
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "disconnected" });
  });

  afterEach(() => {
    cleanup();
    server.resetHandlers();
    useAuthStore.getState().clearAuth();
    localStorage.clear();
  });

  afterAll(() => {
    server.close();
  });

  it("falls back safely to ALL when localStorage is unset or invalid", async () => {
    localStorage.setItem(KITCHEN_STATION_STORAGE_KEY, "INVALID_STATION");

    render(<KitchenBoardPage enableRealtime={false} />);

    const select = screen.getByTestId("kitchen-station-select") as HTMLSelectElement;
    expect(select.value).toBe("ALL");
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      "ALL",
      "HOT_KITCHEN",
      "GRILL",
      "BEVERAGES",
      "DESSERTS",
    ]);

    await waitFor(() => {
      expect(screen.getByText(/ORD-2001/)).toBeTruthy();
    });
  });

  it("persists station in localStorage and passes ?station= to GET /api/v1/kitchen/orders", async () => {
    const requestedUrls: string[] = [];
    server.use(
      http.get("*/api/v1/kitchen/orders", ({ request }) => {
        requestedUrls.push(request.url);
        return HttpResponse.json(mockKitchenOrders);
      }),
    );

    render(<KitchenBoardPage enableRealtime={false} />);

    await waitFor(() => {
      expect(requestedUrls.length).toBe(1);
    });
    expect(new URL(requestedUrls[0]).searchParams.get("station")).toBeNull();

    const select = screen.getByTestId("kitchen-station-select") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "GRILL" } });

    await waitFor(() => {
      expect(requestedUrls.length).toBe(2);
    });
    expect(localStorage.getItem(KITCHEN_STATION_STORAGE_KEY)).toBe("GRILL");
    expect(new URL(requestedUrls[1]).searchParams.get("station")).toBe("GRILL");

    fireEvent.change(select, { target: { value: "BEVERAGES" } });
    await waitFor(() => {
      expect(requestedUrls.length).toBe(3);
    });
    expect(localStorage.getItem(KITCHEN_STATION_STORAGE_KEY)).toBe("BEVERAGES");
    expect(new URL(requestedUrls[2]).searchParams.get("station")).toBe("BEVERAGES");
  });
});

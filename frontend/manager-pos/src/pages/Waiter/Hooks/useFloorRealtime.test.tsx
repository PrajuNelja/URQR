// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useCentrifugo: vi.fn(),
  notificationInfo: vi.fn(),
}));

vi.mock("../../../components/Notification/useNotification", () => ({
  useNotification: () => ({ info: mocks.notificationInfo }),
}));
vi.mock("../../Table_Management/Hooks/useCentrifugo", () => ({
  useCentrifugo: mocks.useCentrifugo,
}));

import { useAuthStore } from "../../../lib/authStore";
import type {
  CentrifugoStatus,
} from "../../../lib/centrifugo/centrifugoStore";
import type { UseCentrifugoOptions } from "../../Table_Management/Hooks/useCentrifugo";
import { getFloorRealtimeQueryKeys, useFloorRealtime } from "./useFloorRealtime";

describe("useFloorRealtime", () => {
  let queryClient: QueryClient;
  let currentStatus: CentrifugoStatus;
  let callbacks: UseCentrifugoOptions | null;

  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    currentStatus = "disconnected";
    callbacks = null;
    mocks.notificationInfo.mockReset();
    mocks.useCentrifugo.mockReset();
    mocks.useCentrifugo.mockImplementation((options: UseCentrifugoOptions = {}) => {
      callbacks = options;
      return {
        status: currentStatus,
        isConnected: currentStatus === "connected",
        ordersChannel: "hotel:floor-1:orders",
        catalogChannel: "hotel:floor-1:catalog",
        kitchenChannel: null,
        lastOrder: null,
        lastOrderPaid: null,
        lastOrderStatusChange: null,
        unreadCount: 0,
      };
    });
    useAuthStore.setState({ tenantId: "floor-1" });
  });

  afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it("uses tenant-scoped keys for all floor data", () => {
    expect(getFloorRealtimeQueryKeys("hotel-1")).toEqual({
      tablesLive: ["tables", "live", "hotel-1"],
      kitchenOrders: ["kitchen", "orders", "hotel-1"],
      ordersList: ["orders", "list", "hotel-1"],
      ordersDetail: ["orders", "detail", "hotel-1"],
    });
  });

  it("invalidates floor data and shows a non-blocking ready notification", async () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    renderHook(() => useFloorRealtime(), { wrapper: Wrapper });

    act(() => {
      callbacks?.onOrder?.({
        orderId: "order-1",
        orderNumber: "104",
        totalAmount: 0,
        status: "OPEN",
        eventType: "kitchen.status_changed",
        kitchenStatus: "READY",
      });
    });

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(4));
    expect(mocks.notificationInfo).toHaveBeenCalledWith(
      "Order #104 is ready to serve.",
    );
  });

  it("forces active HTTP queries to refresh after a Centrifugo reconnect", async () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    currentStatus = "connected";
    const { rerender } = renderHook(() => useFloorRealtime(), { wrapper: Wrapper });

    currentStatus = "disconnected";
    rerender();
    currentStatus = "connected";
    rerender();

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(4));
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["tables", "live", "floor-1"],
      refetchType: "active",
    });
  });
});

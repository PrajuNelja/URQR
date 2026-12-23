/* @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./apiClient";
import { useAuthStore } from "./authStore";
import { useHotelProfile } from "./useHotelProfile";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useHotelProfile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ tenantId: null, user: null });
  });

  it("returns hotelName and hotelUpiId from /hotel response", async () => {
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Manager", role: "MANAGER" },
    });
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { id: "HTLGRA0001", name: "Grand Horizon", upiId: "grand@okaxis" },
    });

    const { result } = renderHook(() => useHotelProfile(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hotelName).toBe("Grand Horizon");
    expect(result.current.hotelUpiId).toBe("grand@okaxis");
  });

  it("falls back to empty string when /hotel response omits upiId", async () => {
    useAuthStore.setState({ tenantId: "HTLGRA0001" });
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { id: "HTLGRA0001", name: "Grand Horizon" },
    });

    const { result } = renderHook(() => useHotelProfile(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.hotelUpiId).toBe("");
  });

  it("fetches GET /hotel dynamically for COOK accounts", async () => {
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      user: { id: "cook-1", name: "Chef", role: "COOK" },
    });
    const getSpy = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: { id: "HTLGRA0001", name: "Coastal Spice" },
    });

    const { result } = renderHook(() => useHotelProfile(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getSpy).toHaveBeenCalledWith("/hotel");
    expect(result.current.hotelName).toBe("Coastal Spice");
  });
});

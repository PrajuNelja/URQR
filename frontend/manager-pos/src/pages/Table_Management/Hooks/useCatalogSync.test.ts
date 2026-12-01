// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../lib/authStore";
import * as catalogStorage from "../../../lib/indexedDB/catalogStorage";
import { useCatalogSync } from "./useCatalogSync";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe("useCatalogSync", () => {
  beforeEach(() => {
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      accessToken: "live-jwt-token",
    });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearAuth();
  });

  it("fetches /api/v1/menu/items/all, maps GST/category/fallbacks, filters unavailable items, and caches to IndexedDB", async () => {
    const saveCatalogSpy = vi
      .spyOn(catalogStorage, "saveCatalog")
      .mockResolvedValue(undefined);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: "SOUGRA0001",
          name: "Masala Dosa",
          categoryName: "South Meals",
          description: null,
          price: "80.00",
          available: true,
          cgstRate: "2.50",
          sgstRate: 2.5,
          vatRate: 0,
          discountPercent: 5,
        },
        {
          id: "SOUGRA0002",
          name: "Sold Out Item",
          categoryName: "South Meals",
          price: 90,
          available: false,
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useCatalogSync(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/menu/items/all",
      expect.objectContaining({
        headers: { Authorization: "Bearer live-jwt-token" },
      })
    );
    expect(result.current.data).toEqual([
      {
        id: "SOUGRA0001",
        name: "Masala Dosa",
        category: "South Meals",
        description: "",
        price: 80,
        stock: undefined,
        lowStockThreshold: undefined,
        imageUrl: undefined,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 5,
      },
    ]);
    expect(saveCatalogSpy).toHaveBeenCalledWith(
      expect.stringContaining("HTLGRA0001"),
      result.current.data
    );
  });

  it("falls back to IndexedDB cached catalog when live API returns 503 or network fails", async () => {
    const cachedDishes = [
      {
        id: "SOUGRA0001",
        name: "Cached Dosa",
        category: "South Meals",
        description: "",
        price: 80,
      },
    ];
    vi.spyOn(catalogStorage, "getCatalog").mockResolvedValue(cachedDishes);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
      })
    );

    const { result } = renderHook(() => useCatalogSync(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(cachedDishes);
  });
});

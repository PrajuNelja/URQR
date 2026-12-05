// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../../lib/authStore";
import * as catalogStorage from "../../../lib/indexedDB/catalogStorage";
import { POS_CATALOG_QUERY_KEY } from "../../../queryClient";
import { useCatalogSync, useMenuMutations } from "./useCatalogSync";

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

function createWrapper() {
  return createTestContext().Wrapper;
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

  it("fetches /api/v1/menu/items/all, maps GST/category/fallbacks, keeps unavailable items as out-of-stock, and caches to IndexedDB", async () => {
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
        available: true,
        stock: undefined,
        lowStockThreshold: undefined,
        imageUrl: undefined,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 5,
      },
      {
        id: "SOUGRA0002",
        name: "Sold Out Item",
        category: "South Meals",
        description: "",
        price: 90,
        available: false,
        stock: 0,
        lowStockThreshold: undefined,
        imageUrl: undefined,
        cgstRate: undefined,
        sgstRate: undefined,
        vatRate: undefined,
        discountPercent: undefined,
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

  it("clears IndexedDB and refetches shared catalog when invalidate() is called", async () => {
    const clearCatalogSpy = vi
      .spyOn(catalogStorage, "clearCatalog")
      .mockResolvedValue(undefined);
    vi.spyOn(catalogStorage, "saveCatalog").mockResolvedValue(undefined);

    let callCount = 0;
    const fetchMock = vi.fn().mockImplementation(async () => {
      callCount += 1;
      return {
        ok: true,
        json: async () => [
          {
            id: "SOUGRA0001",
            name: callCount === 1 ? "Masala Dosa" : "Ghee Roast Dosa",
            categoryName: "South Meals",
            price: 80,
            available: true,
          },
        ],
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { queryClient, Wrapper } = createTestContext();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useCatalogSync(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data?.[0]?.name).toBe("Masala Dosa"));

    await act(async () => {
      await result.current.invalidate();
    });

    expect(clearCatalogSpy).toHaveBeenCalledWith(expect.stringContaining("HTLGRA0001"));
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: POS_CATALOG_QUERY_KEY, refetchType: "active" }),
    );
    await waitFor(() => expect(result.current.data?.[0]?.name).toBe("Ghee Roast Dosa"));
  });

  it("invalidates IndexedDB and TanStack Query after category and item mutations", async () => {
    const clearCatalogSpy = vi
      .spyOn(catalogStorage, "clearCatalog")
      .mockResolvedValue(undefined);
    vi.spyOn(catalogStorage, "saveCatalog").mockResolvedValue(undefined);

    let itemAvailable = true;
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/v1/menu/categories" && init?.method === "POST") {
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: "CAT01", name: "Beverages", active: true }),
        };
      }
      if (url.endsWith("/availability") && init?.method === "PATCH") {
        itemAvailable = false;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: "SOUGRA0001",
            categoryId: "CAT01",
            name: "Masala Dosa",
            price: 80,
            available: false,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            id: "SOUGRA0001",
            name: "Masala Dosa",
            categoryName: "South Meals",
            price: 80,
            available: itemAvailable,
          },
        ],
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { Wrapper } = createTestContext();
    const { result } = renderHook(
      () => ({
        catalog: useCatalogSync(),
        mutations: useMenuMutations(),
      }),
      { wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current.catalog.data).toHaveLength(1));

    await act(async () => {
      await result.current.mutations.createCategory.mutateAsync({ name: "Beverages" });
    });
    expect(clearCatalogSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.mutations.toggleItemAvailability.mutateAsync({
        id: "SOUGRA0001",
        available: false,
      });
    });
    expect(clearCatalogSpy).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(result.current.catalog.data?.[0]?.available).toBe(false);
      expect(result.current.catalog.data?.[0]?.stock).toBe(0);
    });
  });
});

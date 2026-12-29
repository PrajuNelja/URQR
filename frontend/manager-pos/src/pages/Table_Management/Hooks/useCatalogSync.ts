
import { useCallback, useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../../lib/authStore";
import {
  clearCatalog,
  getCatalog,
  saveCatalog,
} from "../../../lib/indexedDB/catalogStorage";
import { POS_CATALOG_QUERY_KEY, queryClient as appQueryClient } from "../../../queryClient";
import {
  createCategory,
  createItem,
  deleteCategory,
  deleteItem,
  toggleItemAvailability,
  updateCategory,
  updateItem,
  type CategoryInput,
  type MenuItemInput,
} from "../Components/Billing/catalogApi";
import type { Dish } from "../Types/billing.types";

export const POS_MENU_CATEGORIES_KEY = ["pos", "menu", "categories"] as const;
export const POS_MENU_ITEMS_KEY = ["pos", "menu", "items"] as const;

export function getCatalogStoreId(tenantId: string | null): string | null {
  return tenantId ? `${import.meta.env.DEV ? "dev" : "prod"}:${tenantId}` : null;
}

export async function invalidateCatalogSync(
  client: QueryClient = appQueryClient,
  tenantId: string | null = useAuthStore.getState().tenantId,
): Promise<void> {
  const storeId = getCatalogStoreId(tenantId);
  if (storeId) {
    try {
      await clearCatalog(storeId);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error("[CATALOG SYNC] Failed to clear IndexedDB cache", error);
      }
    }
  }
  await Promise.all([
    client.invalidateQueries({ queryKey: POS_CATALOG_QUERY_KEY, refetchType: "active" }),
    client.invalidateQueries({ queryKey: POS_MENU_CATEGORIES_KEY, refetchType: "active" }),
    client.invalidateQueries({ queryKey: POS_MENU_ITEMS_KEY, refetchType: "active" }),
    client.invalidateQueries({ queryKey: ["pos", "waiter-menu-items"], refetchType: "active" }),
    client.invalidateQueries({ queryKey: ["pos", "waiter-kitchen-tickets"], refetchType: "active" }),
    client.invalidateQueries({ queryKey: ["pos", "waiter-ready-tickets"], refetchType: "active" }),
    client.invalidateQueries({ queryKey: ["pos", "waiter-order-detail"], refetchType: "active" }),
    client.invalidateQueries({ queryKey: ["pos", "waiter-table-orders"], refetchType: "active" }),
  ]);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("urqr:catalog-updated"));
  }
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }

  return undefined;
}

// Only successful API responses are written to IndexedDB.
async function fetchCatalog(
  signal: AbortSignal,
  token: string
): Promise<Dish[]> {
  const endpoint = "/api/v1/menu/items/all";

  const response = await fetch(endpoint, {
    signal,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new CatalogHttpError(response.status);
  }

  const data: unknown = await response.json();

  if (!Array.isArray(data)) {
    throw new Error("Invalid catalog response");
  }

  const seen = new Set<string>();
  const dishes: Dish[] = [];

  for (const value of data) {
    if (typeof value !== "object" || value === null) {
      throw new Error("Invalid catalog product");
    }

    const item = value as Record<string, unknown>;

    const isAvailable = item.available !== false;
    const resolvedStock = !isAvailable
      ? 0
      : typeof item.stock === "number"
        ? item.stock
        : undefined;

    const rawId = item.id;

    const id: string | number | null =
      typeof rawId === "number" &&
      Number.isSafeInteger(rawId) &&
      rawId > 0
        ? rawId
        : typeof rawId === "string" && rawId.trim().length > 0
          ? rawId.trim()
          : null;

    const price =
      typeof item.price === "number" ||
      (typeof item.price === "string" && item.price.trim() !== "")
        ? Number(item.price)
        : NaN;

    if (
      id === null ||
      seen.has(String(id)) ||
      !Number.isFinite(price) ||
      price < 0 ||
      typeof item.name !== "string" ||
      !item.name.trim()
    ) {
      throw new Error("Invalid catalog product identity or price");
    }

    seen.add(String(id));

    dishes.push({
      id,
      name: item.name,
      category:
        typeof item.categoryName === "string" && item.categoryName.trim()
          ? item.categoryName
          : typeof item.category === "string" && item.category.trim()
            ? item.category
            : "Main Course",
      description:
        typeof item.description === "string" ? item.description : "",
      // Backend returns BigDecimal price in Rupees.
      price,
      available: isAvailable,
      stock: resolvedStock,
      lowStockThreshold:
        typeof item.lowStockThreshold === "number"
          ? item.lowStockThreshold
          : undefined,
      imageUrl:
        typeof item.imageUrl === "string" ? item.imageUrl : undefined,
      cgstRate: toOptionalNumber(item.cgstRate),
      sgstRate: toOptionalNumber(item.sgstRate),
      vatRate: toOptionalNumber(item.vatRate),
      discountPercent: toOptionalNumber(item.discountPercent),
      promo:
        item.promo && typeof item.promo === "object"
          ? (item.promo as Dish["promo"])
          : null,
      addons: Array.isArray(item.addons)
        ? item.addons
            .filter(
              (a): a is Record<string, unknown> =>
                typeof a === "object" && a !== null && typeof (a as Record<string, unknown>).id === "string" && typeof (a as Record<string, unknown>).name === "string",
            )
            .map((a, idx) => ({
              id: String(a.id),
              name: String(a.name),
              priceDelta: toOptionalNumber(a.priceDelta) ?? 0,
              available: a.available !== false,
              sortOrder: typeof a.sortOrder === "number" ? a.sortOrder : idx,
            }))
        : undefined,
    });
  }

  return dishes;
}

class CatalogHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Catalog request failed (${status})`);
    this.status = status;
  }
}

export function useCatalogSync() {
  const queryClient = useQueryClient();

  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);

  const storeId = getCatalogStoreId(tenantId);

  const queryKey = [...POS_CATALOG_QUERY_KEY, storeId];

  const query = useQuery<Dish[]>({
    queryKey,
    enabled: Boolean(storeId && token),
    networkMode: "always",
    refetchOnReconnect: "always",
    refetchOnMount: "always",
    retry: false,

    queryFn: async ({ signal }) => {
      if (!storeId || !token) {
        throw new Error("Catalog requires an authenticated tenant");
      }

      try {
        if (!navigator.onLine) {
          throw new TypeError("Offline");
        }

        const products = await fetchCatalog(signal, token);

        if (signal.aborted) {
          throw new Error("Catalog request cancelled");
        }

        try {
          await saveCatalog(storeId, products);

          console.info(
            `[CATALOG SYNC] Saved ${products.length} fresh products for ${storeId}`
          );
        } catch (error) {
          if (import.meta.env.DEV) {
            console.error(
              "[CATALOG SYNC] IndexedDB write failed",
              error
            );
          }
        }

        return products;
      } catch (error) {
        if (signal.aborted) throw error;

        if (
          !(error instanceof TypeError) &&
          !(error instanceof CatalogHttpError && error.status >= 500)
        ) {
          throw error;
        }

        const cached = await getCatalog<Dish>(storeId);

        if (cached !== null) {
          console.info(
            `[CATALOG SYNC] Loaded ${cached.length} cached products from IndexedDB`
          );

          return cached;
        }

        throw error;
      }
    },
  });

  // Clear IndexedDB cache and refresh TanStack Query immediately after menu mutations.
  const invalidate = useCallback(async () => {
    if (!storeId || !token) return;
    await invalidateCatalogSync(queryClient, tenantId);
  }, [queryClient, storeId, tenantId, token]);

  const { refetch } = query;

  useEffect(() => {
    const handleBackendOnline = () => {
      if (storeId && token) {
        void refetch();
      }
    };

    window.addEventListener(
      "urqr:backend-online",
      handleBackendOnline
    );

    return () => {
      window.removeEventListener(
        "urqr:backend-online",
        handleBackendOnline
      );
    };
  }, [refetch, storeId, token]);

  return {
    ...query,
    invalidate,
  };
}

useCatalogSync.invalidate = (client: QueryClient = appQueryClient) =>
  invalidateCatalogSync(client);

export function useMenuMutations() {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken) ?? undefined;
  const onSuccess = () => invalidateCatalogSync(queryClient, tenantId);

  return {
    createCategory: useMutation({
      mutationFn: (input: CategoryInput) => createCategory(input, token),
      onSuccess,
    }),
    updateCategory: useMutation({
      mutationFn: ({ id, input }: { id: string; input: CategoryInput }) =>
        updateCategory(id, input, token),
      onSuccess,
    }),
    deleteCategory: useMutation({
      mutationFn: (id: string) => deleteCategory(id, token),
      onSuccess,
    }),
    createItem: useMutation({
      mutationFn: (input: MenuItemInput) => createItem(input, token),
      onSuccess,
    }),
    updateItem: useMutation({
      mutationFn: ({ id, input }: { id: string; input: MenuItemInput }) =>
        updateItem(id, input, token),
      onSuccess,
    }),
    toggleItemAvailability: useMutation({
      mutationFn: ({ id, available }: { id: string; available: boolean }) =>
        toggleItemAvailability(id, available, token),
      onSuccess,
    }),
    deleteItem: useMutation({
      mutationFn: (id: string) => deleteItem(id, token),
      onSuccess,
    }),
  };
}

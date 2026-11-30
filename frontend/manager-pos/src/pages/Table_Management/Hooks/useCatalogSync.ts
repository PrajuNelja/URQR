import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../../lib/authStore";
import { getCatalog, saveCatalog } from "../../../lib/indexedDB/catalogStorage";
import { POS_CATALOG_QUERY_KEY } from "../../../queryClient";
import type { Dish } from "../Types/billing.types";

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

// Only successful API responses are written to IndexedDB.
async function fetchCatalog(signal: AbortSignal, token: string): Promise<Dish[]> {
  // 1. Pointing to the live Spring Boot backend via Vite proxy
  const endpoint = "/api/v1/menu/items/all";

  const response = await fetch(endpoint, {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new CatalogHttpError(response.status);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error("Invalid catalog response");

  const seen = new Set<string>();
  const dishes: Dish[] = [];
  for (const value of data) {
    if (typeof value !== "object" || value === null) {
      throw new Error("Invalid catalog product");
    }
    const item = value as Record<string, unknown>;
    if (item.available === false) {
      continue;
    }

    const rawId = item.id;
    const id: string | number | null =
      typeof rawId === "number" && Number.isSafeInteger(rawId) && rawId > 0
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
      description: typeof item.description === "string" ? item.description : "",
      // Backend MenuItemController returns BigDecimal price in Rupees
      price,
      stock: typeof item.stock === "number" ? item.stock : undefined,
      lowStockThreshold:
        typeof item.lowStockThreshold === "number"
          ? item.lowStockThreshold
          : undefined,
      imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : undefined,
      cgstRate: toOptionalNumber(item.cgstRate),
      sgstRate: toOptionalNumber(item.sgstRate),
      vatRate: toOptionalNumber(item.vatRate),
      discountPercent: toOptionalNumber(item.discountPercent),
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
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);
  const storeId = tenantId ? `${import.meta.env.DEV ? "dev" : "prod"}:${tenantId}` : null;

  const query = useQuery<Dish[]>({
    queryKey: [...POS_CATALOG_QUERY_KEY, storeId],
    enabled: Boolean(storeId && token),
    networkMode: "always",
    refetchOnReconnect: "always",
    refetchOnMount: "always",
    retry: false,
    queryFn: async ({ signal }) => {
      if (!storeId || !token) throw new Error("Catalog requires an authenticated tenant");
      try {
        if (!navigator.onLine) throw new TypeError("Offline");
        const products = await fetchCatalog(signal, token);
        if (signal.aborted) throw new Error("Catalog request cancelled");
        try {
          await saveCatalog(storeId, products);
          console.info(`[CATALOG SYNC] Saved ${products.length} fresh products for ${storeId}`);
        } catch (error) {
          console.error("[CATALOG SYNC] IndexedDB write failed", error);
        }
        return products;
      } catch (error) {
        if (signal.aborted) throw error;
        if (!(error instanceof TypeError) && !(error instanceof CatalogHttpError && error.status >= 500)) throw error;
        const cached = await getCatalog<Dish>(storeId);
        if (cached !== null) {
          console.info(`[CATALOG SYNC] Loaded ${cached.length} cached products from IndexedDB`);
          return cached;
        }
        throw error;
      }
    },
  });

  useEffect(() => {
    const handleBackendOnline = () => {
      if (storeId && token) {
        void query.refetch();
      }
    };
    window.addEventListener("urqr:backend-online", handleBackendOnline);
    return () => {
      window.removeEventListener("urqr:backend-online", handleBackendOnline);
    };
  }, [query, storeId, token]);

  return query;
}
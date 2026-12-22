import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../../../lib/apiClient";

export interface KitchenPosMenuItem {
  id: string;
  name: string;
  price: number | string;
  categoryName?: string | null;
  available: boolean;
  imageUrl?: string | null;
}

const MENU_CACHE_KEY = "urqr_pos_kds_menu_v2";

function readCachedMenu(): KitchenPosMenuItem[] {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return [];
    }
    const raw = window.localStorage.getItem(MENU_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as KitchenPosMenuItem[]) : [];
  } catch {
    return [];
  }
}

function writeCachedMenu(items: KitchenPosMenuItem[]): void {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
      return;
    }
    window.localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function useKitchenPosMenu({
  enabled,
  isOnline,
}: {
  enabled: boolean;
  isOnline: boolean;
}) {
  const [items, setItems] = useState<KitchenPosMenuItem[]>(() => readCachedMenu());
  const [search, setSearch] = useState("");
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!enabled) return;
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return;
    }
    const cached = readCachedMenu();
    queueMicrotask(() => {
      if (cached.length === 0) setLoading(true);
      else setItems((current) => (current.length === 0 ? cached : current));
    });

    let controller: AbortController | undefined;
    const refresh = () => {
      if (!navigator.onLine) return;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      void apiClient.get<KitchenPosMenuItem[]>("/menu/items/all", {
        signal: requestController.signal,
      })
      .then((response) => {
        if (!requestController.signal.aborted && Array.isArray(response.data)) {
          const normalizedItems = response.data.map((item) => {
            const raw = item as KitchenPosMenuItem & { image_url?: string | null };
            return {
              ...raw,
              imageUrl: raw.imageUrl ?? raw.image_url ?? null,
            };
          });
          setItems(normalizedItems);
          writeCachedMenu(normalizedItems);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (!requestController.signal.aborted) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setError("");
          } else {
            setError(
              loadError instanceof Error
                ? loadError.message
                : "Unable to load menu items.",
            );
          }
        }
      })
      .finally(() => {
        if (!requestController.signal.aborted) setLoading(false);
      });
    };

    refresh();
    const intervalId = window.setInterval(refresh, 12_000);
    window.addEventListener("urqr:catalog-updated", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller?.abort();
      window.clearInterval(intervalId);
      window.removeEventListener("urqr:catalog-updated", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [enabled, isOnline]);

  const toggleAvailability = useCallback(
    async (item: KitchenPosMenuItem) => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        return;
      }
      const nextAvailable = !item.available;
      setUpdatingIds((current) => new Set(current).add(item.id));
      try {
        const res = await apiClient.patch<KitchenPosMenuItem>(
          `/menu/items/${encodeURIComponent(item.id)}/availability`,
          { available: nextAvailable },
        );
        setItems((current) => {
          const next = current.map((candidate) =>
            candidate.id === item.id
              ? { ...candidate, ...res.data, categoryName: candidate.categoryName }
              : candidate,
          );
          writeCachedMenu(next);
          return next;
        });
        setError("");
      } catch (toggleError: unknown) {
        setError(
          toggleError instanceof Error
            ? toggleError.message
            : "Failed to update menu availability.",
        );
      } finally {
        setUpdatingIds((current) => {
          const next = new Set(current);
          next.delete(item.id);
          return next;
        });
      }
    },
    [isOnline],
  );

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleItems = items.filter(
    (item) =>
      !normalizedSearch ||
      item.name.toLocaleLowerCase().includes(normalizedSearch) ||
      (item.categoryName ?? "").toLocaleLowerCase().includes(normalizedSearch),
  );

  return {
    items: visibleItems,
    totalItemCount: items.length,
    search,
    setSearch,
    isLoading,
    error,
    updatingIds,
    toggleAvailability,
  };
}

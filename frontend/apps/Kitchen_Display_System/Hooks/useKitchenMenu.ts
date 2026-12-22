import { useCallback, useEffect, useState } from "react";
import * as menuService from "../Services/menuService";
import { getTicketErrorMessage } from "../Config/kitchenConfig";
import type { MenuItem } from "../Types/kitchen";

type ToastType = "success" | "info" | "warning";

const MENU_CACHE_KEY = "urqr_kds_menu_v2";

function readCachedMenu(): MenuItem[] {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") return [];
    const raw = window.localStorage.getItem(MENU_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MenuItem[]) : [];
  } catch {
    return [];
  }
}

function writeCachedMenu(items: MenuItem[]) {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") return;
    window.localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function useKitchenMenu({
  enabled,
  isOnline = true,
  showToast,
}: {
  enabled: boolean;
  isOnline?: boolean;
  showToast: (message: string, type?: ToastType) => void;
}) {
  const [items, setItems] = useState<MenuItem[]>(() => readCachedMenu());
  const [search, setSearch] = useState("");
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!enabled) return;
    const cached = readCachedMenu();
    if (cached.length > 0 && items.length === 0) {
      setItems(cached);
    }
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setError("");
      setLoading(false);
      return;
    }
    setLoading(cached.length === 0 && items.length === 0);
    let controller: AbortController | undefined;
    const refresh = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      void menuService.fetchMenuItems(requestController.signal)
      .then((menuItems) => {
        if (!requestController.signal.aborted) {
          setItems(menuItems);
          writeCachedMenu(menuItems);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (!requestController.signal.aborted) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setError("");
          } else {
            setError(getTicketErrorMessage(loadError));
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

  const toggleAvailability = useCallback(async (item: MenuItem) => {
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      showToast("Offline mode — menu updates are paused until online.", "warning");
      return;
    }
    const nextAvailable = !item.available;
    setUpdatingIds((current) => new Set(current).add(item.id));
    try {
      const updated = await menuService.setMenuItemAvailability(item.id, nextAvailable);
      setItems((current) => {
        const next = current.map((candidate) =>
          candidate.id === item.id
            ? { ...candidate, ...updated, categoryName: candidate.categoryName }
            : candidate,
        );
        writeCachedMenu(next);
        return next;
      });
      showToast(
        item.name + " marked " + (updated.available ? "available" : "unavailable"),
        updated.available ? "success" : "warning",
      );
    } catch (toggleError) {
      showToast(getTicketErrorMessage(toggleError), "warning");
    } finally {
      setUpdatingIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }, [isOnline, showToast]);

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleItems = items.filter((item) =>
    !normalizedSearch ||
    item.name.toLocaleLowerCase().includes(normalizedSearch) ||
    (item.categoryName ?? "").toLocaleLowerCase().includes(normalizedSearch),
  );

  return {
    items: visibleItems,
    search,
    setSearch,
    isLoading,
    error,
    updatingIds,
    toggleAvailability,
    availableCount: items.filter((item) => item.available).length,
    unavailableCount: items.filter((item) => !item.available).length,
  };
}

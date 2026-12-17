import { useCallback, useEffect, useState } from "react";
import * as menuService from "../Services/menuService";
import { getTicketErrorMessage } from "../Config/kitchenConfig";
import type { MenuItem } from "../Types/kitchen";

type ToastType = "success" | "info" | "warning";

export function useKitchenMenu({
  enabled,
  showToast,
}: {
  enabled: boolean;
  showToast: (message: string, type?: ToastType) => void;
}) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [search, setSearch] = useState("");
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    void menuService
      .fetchMenuItems(controller.signal)
      .then((menuItems) => {
        if (!controller.signal.aborted) {
          setItems(menuItems);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(getTicketErrorMessage(loadError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [enabled]);

  const toggleAvailability = useCallback(async (item: MenuItem) => {
    const nextAvailable = !item.available;
    setUpdatingIds((current) => new Set(current).add(item.id));
    try {
      const updated = await menuService.setMenuItemAvailability(item.id, nextAvailable);
      setItems((current) => current.map((candidate) =>
        candidate.id === item.id
          ? { ...candidate, ...updated, categoryName: candidate.categoryName }
          : candidate,
      ));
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
  }, [showToast]);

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

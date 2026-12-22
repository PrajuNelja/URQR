import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useKitchenRealtime } from "./useKitchenRealtime";
import {
  KITCHEN_FALLBACK_POLL_INTERVAL_MS,
  KITCHEN_RECONCILE_INTERVAL_MS,
  getServicePoint,
  getTicketErrorMessage,
  playKitchenChime,
} from "../Config/kitchenConfig";
import type { KitchenTicket, KitchenStatus } from "../Types/kitchen";
import type { KitchenStation } from "../Config/kitchenConfig";
import * as kitchenService from "../Services/kitchenService";

type ToastType = "success" | "info" | "warning";
const PARCEL_READY_WINDOW_MS = 180000;
const PARCEL_READY_STORAGE_PREFIX = "urqr:kds:parcel-ready-since:";
const PARCEL_READY_SNAPSHOT_PREFIX = "urqr:kds:parcel-ready-snapshot:v1:";

type ParcelReadySnapshot = { readySince: number; ticket: KitchenTicket };

function getParcelServerReadySince(ticket: KitchenTicket): number | undefined {
  if (ticket.kitchenStatus === "SERVED") {
    const completedAt = Date.parse(ticket.kitchenUpdatedAt ?? "");
    if (Number.isFinite(completedAt)) return completedAt;
  }
  const itemReadyTimes = ticket.items
    .filter((item) => ["READY", "SERVED"].includes(item.kitchenStatus ?? ticket.kitchenStatus))
    .map((item) => Date.parse(item.kitchenUpdatedAt ?? ""))
    .filter(Number.isFinite);
  if (itemReadyTimes.length > 0) return Math.min(...itemReadyTimes);
  const ticketUpdatedAt = Date.parse(ticket.kitchenUpdatedAt ?? "");
  return Number.isFinite(ticketUpdatedAt) ? ticketUpdatedAt : undefined;
}

function readParcelReadySnapshots(station: KitchenStation): Record<string, ParcelReadySnapshot> {
  try {
    const raw = window.localStorage.getItem(`${PARCEL_READY_SNAPSHOT_PREFIX}${station}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, ParcelReadySnapshot> : {};
  } catch {
    return {};
  }
}

function storeParcelReadySnapshot(station: KitchenStation, ticket: KitchenTicket, readySince: number): void {
  try {
    const snapshots = readParcelReadySnapshots(station);
    const readyItems = ticket.items
      .filter((item) => ["READY", "SERVED"].includes(item.kitchenStatus ?? ticket.kitchenStatus))
      .map((item) => ({ ...item, kitchenStatus: "READY" as const }));
    if (readyItems.length === 0) return;
    const pickupHoldItemIds = ticket.items.flatMap((item) =>
      (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED" && item.id ? [item.id] : [],
    );
    snapshots[ticket.id] = {
      readySince,
      ticket: {
        ...ticket,
        kitchenStatus: "READY",
        items: readyItems,
        parcelPickupHoldItemIds: pickupHoldItemIds,
      },
    };
    window.localStorage.setItem(`${PARCEL_READY_SNAPSHOT_PREFIX}${station}`, JSON.stringify(snapshots));
  } catch {
    // Keep the live timer working when browser storage is unavailable.
  }
}

function rememberParcelReadyTicket(ticket: KitchenTicket, station: KitchenStation): void {
  if (getServicePoint(ticket) !== "PARCEL") return;
  if (!ticket.items.some((item) => ["READY", "SERVED"].includes(item.kitchenStatus ?? ticket.kitchenStatus))) return;
  const serverTimestamp = Date.parse(ticket.kitchenUpdatedAt ?? "");
  const readySince = getParcelReadySince(ticket.id) ?? (Number.isFinite(serverTimestamp) ? serverTimestamp : Date.now());
  storeParcelReadySince(ticket.id, readySince);
  storeParcelReadySnapshot(station, ticket, readySince);
}

function getParcelReadySince(ticketId: string): number | undefined {
  try {
    const value = Number(window.localStorage.getItem(`${PARCEL_READY_STORAGE_PREFIX}${ticketId}`));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

function storeParcelReadySince(ticketId: string, readySince: number): void {
  try {
    window.localStorage.setItem(`${PARCEL_READY_STORAGE_PREFIX}${ticketId}`, String(readySince));
  } catch {
    // The in-memory timer still works when browser storage is unavailable.
  }
}

function getTicketCacheKey(station: KitchenStation) {
  return `urqr_kds_tickets_v1_${station}`;
}

function readCachedTickets(station: KitchenStation): KitchenTicket[] {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") return [];
    const raw = window.localStorage.getItem(getTicketCacheKey(station));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as KitchenTicket[]) : [];
  } catch {
    return [];
  }
}

function writeCachedTickets(station: KitchenStation, tickets: KitchenTicket[]) {
  try {
    if (typeof window === "undefined" || typeof window.localStorage === "undefined") return;
    window.localStorage.setItem(getTicketCacheKey(station), JSON.stringify(tickets));
  } catch {
    // Ignore storage quota errors
  }
}

export function useKitchenBoard(
  enabled: boolean,
  showToast: (message: string, type?: ToastType) => void,
  soundEnabled: boolean,
  station: KitchenStation = "ALL",
  isOnline = true,
) {
  const [tickets, setTickets] = useState<KitchenTicket[]>(() =>
    enabled ? readCachedTickets(station) : [],
  );
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isRealtimeConnected, setRealtimeConnected] = useState(false);
  const [updatingKeys, setUpdatingKeys] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(Date.now());
  const [parcelReadySinceByTicket, setParcelReadySinceByTicket] = useState<Record<string, number>>({});
  const [dismissedCancelledKeys, setDismissedCancelledKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const currentTickets = useRef(tickets);
  const currentStation = useRef(station);
  const requestInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const queuedRefreshTimer = useRef<number | undefined>(undefined);
  const boardActive = useRef(false);
  currentTickets.current = tickets;
  currentStation.current = station;

  useEffect(() => {
    const readyParcelIds = tickets
      .filter((ticket) =>
        getServicePoint(ticket) === "PARCEL" &&
        ticket.items.some((item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "READY"),
      )
      .map((ticket) => ticket.id);
    const next: Record<string, number> = {};
    for (const ticketId of readyParcelIds) {
      const readySince = parcelReadySinceByTicket[ticketId] ?? getParcelReadySince(ticketId) ?? Date.now();
      next[ticketId] = readySince;
      storeParcelReadySince(ticketId, readySince);
      const ticket = tickets.find((candidate) => candidate.id === ticketId);
      if (ticket) storeParcelReadySnapshot(station, ticket, readySince);
    }
    for (const [ticketId, snapshot] of Object.entries(readParcelReadySnapshots(station))) {
      if (Date.now() - snapshot.readySince < PARCEL_READY_WINDOW_MS) {
        next[ticketId] = parcelReadySinceByTicket[ticketId] ?? snapshot.readySince;
      }
    }
    const currentIds = Object.keys(parcelReadySinceByTicket);
    const nextIds = Object.keys(next);
    const unchanged =
      currentIds.length === nextIds.length &&
      nextIds.every((ticketId) => parcelReadySinceByTicket[ticketId] === next[ticketId]);
    if (!unchanged) setParcelReadySinceByTicket(next);
  }, [parcelReadySinceByTicket, station, tickets]);

  const visibleTickets = useMemo(() => {
    const snapshots = readParcelReadySnapshots(station);
    const currentIds = new Set(tickets.map((ticket) => ticket.id));
    const visible = tickets.flatMap((ticket) => {
      if (getServicePoint(ticket) !== "PARCEL") return [ticket];
      const snapshot = snapshots[ticket.id];
      const readySince = parcelReadySinceByTicket[ticket.id]
        ?? getParcelReadySince(ticket.id)
        ?? snapshot?.readySince
        ?? getParcelServerReadySince(ticket);
      let displayTicket: KitchenTicket = { ...ticket, parcelReadySince: readySince };
      const servedItems = ticket.items.filter(
        (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED",
      );
      if (servedItems.length > 0) {
        const readyItems = ticket.items.map((item) =>
          (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED"
            ? { ...item, kitchenStatus: "READY" as const }
            : item,
        );
        const pickupHoldItemIds = servedItems.flatMap((item) => item.id ? [item.id] : []);
        displayTicket = {
          ...ticket,
          kitchenStatus: ticket.kitchenStatus === "SERVED" ? "READY" : ticket.kitchenStatus,
          items: readyItems,
          parcelReadySince: readySince,
          parcelPickupHoldItemIds: pickupHoldItemIds,
        };
      } else if (snapshot && now - snapshot.readySince < PARCEL_READY_WINDOW_MS) {
        const currentItemsById = new Map(ticket.items.filter((item) => item.id).map((item) => [item.id!, item] as const));
        const heldItemIds: string[] = [];
        const heldItems = snapshot.ticket.items.flatMap((savedItem) => {
          const currentItem = savedItem.id ? currentItemsById.get(savedItem.id) : undefined;
          if (currentItem && currentItem.kitchenStatus !== "SERVED") return [];
          if (savedItem.id) heldItemIds.push(savedItem.id);
          return [{ ...savedItem, kitchenStatus: "READY" as const }];
        });
        if (heldItems.length > 0) {
          displayTicket = {
            ...ticket,
            items: [...ticket.items.filter((item) => item.kitchenStatus !== "SERVED"), ...heldItems],
            parcelReadySince: snapshot.readySince,
            parcelPickupHoldItemIds: heldItemIds,
          };
        }
      }
      if (readySince !== undefined && now - readySince >= PARCEL_READY_WINDOW_MS) {
        const items = displayTicket.items.filter((item) => (item.kitchenStatus ?? displayTicket.kitchenStatus) !== "READY");
        return items.length > 0 ? [{ ...displayTicket, items }] : [];
      }
      return [displayTicket];
    }).flatMap((ticket) => {
      if (dismissedCancelledKeys.size === 0) return [ticket];
      const items = ticket.items.filter(
        (item) =>
          !(item.kitchenStatus === "CANCELLED" && item.id && dismissedCancelledKeys.has(`${ticket.id}:${item.id}`)),
      );
      const hasVisibleItems = items.some((item) => item.kitchenStatus !== "SERVED");
      return hasVisibleItems ? [{ ...ticket, items }] : [];
    });

    for (const [ticketId, snapshot] of Object.entries(snapshots)) {
      if (currentIds.has(ticketId) || now - snapshot.readySince >= PARCEL_READY_WINDOW_MS) continue;
      const heldItemIds = snapshot.ticket.items.flatMap((item) => item.id ? [item.id] : []);
      visible.push({
        ...snapshot.ticket,
        parcelReadySince: snapshot.readySince,
        parcelPickupHoldItemIds: heldItemIds,
      });
    }
    return visible;
  }, [dismissedCancelledKeys, now, parcelReadySinceByTicket, station, tickets]);

  const refresh = useCallback(async (signal?: AbortSignal, queueIfInFlight = false) => {
    if (signal?.aborted) return;
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setError("");
      setLoading(false);
      return;
    }
    if (requestInFlight.current) {
      if (queueIfInFlight) refreshQueued.current = true;
      return;
    }
    requestInFlight.current = true;
    setLoading(currentTickets.current.length === 0);
    const requestedStation = currentStation.current;
    try {
      const next = await kitchenService.fetchKitchenOrders(signal, requestedStation);
      if (signal?.aborted || requestedStation !== currentStation.current) return;
      setTickets(next);
      writeCachedTickets(requestedStation, next);
      setError("");
    } catch (fetchError) {
      if (!signal?.aborted) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setError("");
        } else {
          setError(getTicketErrorMessage(fetchError));
        }
      }
    } finally {
      requestInFlight.current = false;
      if (!signal?.aborted) setLoading(false);
      if (refreshQueued.current) {
        refreshQueued.current = false;
        queuedRefreshTimer.current = window.setTimeout(() => {
          queuedRefreshTimer.current = undefined;
          if (boardActive.current) void refresh();
        }, 0);
      }
    }
  }, [isOnline]);

  useEffect(() => {
    if (!enabled) {
      setTickets([]);
      setError("");
      setLoading(false);
      setRealtimeConnected(false);
      boardActive.current = false;
      return;
    }
    boardActive.current = true;
    const cached = readCachedTickets(station);
    if (cached.length > 0) {
      setTickets(cached);
    } else if (isOnline) {
      setTickets([]);
    }
    setError("");
    const controller = new AbortController();
    if (isOnline) {
      void refresh(controller.signal, true);
    } else {
      setLoading(false);
    }
    const clockId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      boardActive.current = false;
      controller.abort();
      window.clearInterval(clockId);
      refreshQueued.current = false;
      if (queuedRefreshTimer.current !== undefined) {
        window.clearTimeout(queuedRefreshTimer.current);
        queuedRefreshTimer.current = undefined;
      }
    };
  }, [enabled, isOnline, refresh, station]);

  useEffect(() => {
    if (!enabled || !isOnline) return;
    const interval = isRealtimeConnected
      ? KITCHEN_RECONCILE_INTERVAL_MS
      : KITCHEN_FALLBACK_POLL_INTERVAL_MS;
    const pollId = window.setInterval(() => void refresh(), interval);
    return () => window.clearInterval(pollId);
  }, [enabled, isOnline, isRealtimeConnected, refresh]);

  const onRealtimeEvent = useCallback(() => {
    if (isOnline) void refresh(undefined, true);
  }, [isOnline, refresh]);

  // The connection hook owns connection lifecycle; its callback is kept stable to avoid reconnect loops.
  const { isRealtimeConnected: realtimeConnected } = useKitchenRealtime(enabled && isOnline, onRealtimeEvent);
  useEffect(() => setRealtimeConnected(realtimeConnected), [realtimeConnected]);

  const replaceTicket = useCallback((updated: KitchenTicket) => {
    rememberParcelReadyTicket(updated, station);
    setTickets((current) => {
      const next = current.filter((ticket) => ticket.id !== updated.id);
      if (updated.items.some((item) => item.kitchenStatus !== "SERVED" && item.kitchenStatus !== "CANCELLED")) {
        next.unshift(updated);
      }
      return next;
    });
  }, [station]);

  const withUpdatingKey = useCallback(async (
    key: string,
    action: () => Promise<KitchenTicket>,
    successMessage: string,
  ) => {
    setUpdatingKeys((current) => new Set(current).add(key));
    try {
      const updated = await action();
      rememberParcelReadyTicket(updated, station);
      if (station === "ALL") replaceTicket(updated);
      else await refresh(undefined, true);
      setError("");
      if (soundEnabled) playKitchenChime();
      showToast(successMessage, "success");
      return true;
    } catch (actionError) {
      const message = getTicketErrorMessage(actionError);
      showToast(message, "warning");
      if (message.toLowerCase().includes("changed")) void refresh();
      return false;
    } finally {
      setUpdatingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }, [isOnline, refresh, replaceTicket, showToast, soundEnabled, station]);

  const advanceItem = useCallback(async (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => {
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      showToast("Offline mode — kitchen status updates are paused until online.", "warning");
      return false;
    }
    const item = ticket.items.find((candidate) => candidate.id === itemId);
    if (!item || !item.id) return;
    const key = ticket.id + ":" + itemId;
    return withUpdatingKey(
      key,
      () => kitchenService.updateKitchenItemStatus(ticket.id, itemId, target),
      item.name + " moved to " + target.toLowerCase(),
    );
  }, [isOnline, showToast, withUpdatingKey]);

  const advanceTicket = useCallback(async (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => {
    if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
      showToast("Offline mode — kitchen status updates are paused until online.", "warning");
      return false;
    }
    const eligible = ticket.items.filter((item) => item.kitchenStatus === from && Boolean(item.id));
    if (!eligible.length) return;
    const key = ticket.id + ":bulk";
    setUpdatingKeys((current) => new Set(current).add(key));
    try {
      // For a homogeneous ticket use the backend's ticket-level transition. Mixed tickets
      // advance only the items shown in this lane, so sibling lane items keep their status.
      const liveItems = ticket.items.filter((item) => item.kitchenStatus !== "SERVED" && item.kitchenStatus !== "CANCELLED");
      let updated = ticket;
      if (station === "ALL" && liveItems.length === eligible.length) {
        updated = await kitchenService.updateKitchenTicketStatus(ticket.id, target);
      } else {
        for (const item of eligible) {
          if (!item.id) continue;
          updated = await kitchenService.updateKitchenItemStatus(ticket.id, item.id, target);
          if (station === "ALL") replaceTicket(updated);
        }
      }
      rememberParcelReadyTicket(updated, station);
      if (station === "ALL") replaceTicket(updated);
      else await refresh(undefined, true);
      if (soundEnabled) playKitchenChime();
      showToast("All " + from.toLowerCase() + " items moved to " + target.toLowerCase(), "success");
      return true;
    } catch (actionError) {
      showToast(getTicketErrorMessage(actionError), "warning");
      void refresh();
      return false;
    } finally {
      setUpdatingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }, [isOnline, refresh, replaceTicket, showToast, soundEnabled, station]);

  const vanishCancelledItem = useCallback((ticketId: string, itemId: string) => {
    setDismissedCancelledKeys((current) => {
      const next = new Set(current);
      next.add(`${ticketId}:${itemId}`);
      return next;
    });
    setTickets((current) => {
      const next = current.flatMap((ticket) => {
        if (ticket.id !== ticketId) return [ticket];
        const items = ticket.items.filter(
          (item) => !(item.id === itemId && item.kitchenStatus === "CANCELLED"),
        );
        const hasVisibleItems = items.some((item) => item.kitchenStatus !== "SERVED");
        return hasVisibleItems ? [{ ...ticket, items }] : [];
      });
      writeCachedTickets(station, next);
      return next;
    });
  }, [station]);

  const activeCount = visibleTickets.filter((ticket) =>
    ticket.items.some((item) =>
      item.kitchenStatus === "QUEUED" ||
      item.kitchenStatus === "PREPARING" ||
      item.kitchenStatus === "READY",
    ),
  ).length;

  return {
    tickets: visibleTickets,
    isLoading,
    error,
    isRealtimeConnected,
    activeCount,
    now,
    updatingKeys,
    refresh: () => void refresh(undefined, true),
    advanceItem,
    advanceTicket,
    vanishCancelledItem,
  };
}


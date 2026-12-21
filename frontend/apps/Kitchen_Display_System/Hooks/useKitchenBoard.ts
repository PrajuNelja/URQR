import { useCallback, useEffect, useRef, useState } from "react";
import { useKitchenRealtime } from "./useKitchenRealtime";
import {
  KITCHEN_FALLBACK_POLL_INTERVAL_MS,
  KITCHEN_RECONCILE_INTERVAL_MS,
  getTicketErrorMessage,
  playKitchenChime,
} from "../Config/kitchenConfig";
import type { KitchenTicket, KitchenStatus } from "../Types/kitchen";
import type { KitchenStation } from "../Config/kitchenConfig";
import * as kitchenService from "../Services/kitchenService";

type ToastType = "success" | "info" | "warning";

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
  const currentTickets = useRef(tickets);
  const currentStation = useRef(station);
  const requestInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const queuedRefreshTimer = useRef<number | undefined>(undefined);
  const boardActive = useRef(false);
  currentTickets.current = tickets;
  currentStation.current = station;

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
    setTickets((current) => {
      const next = current.filter((ticket) => ticket.id !== updated.id);
      if (updated.items.some((item) => item.kitchenStatus !== "SERVED" && item.kitchenStatus !== "CANCELLED")) {
        next.unshift(updated);
      }
      return next;
    });
  }, []);

  const withUpdatingKey = useCallback(async (
    key: string,
    action: () => Promise<KitchenTicket>,
    successMessage: string,
  ) => {
    setUpdatingKeys((current) => new Set(current).add(key));
    try {
      const updated = await action();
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

  const activeCount = tickets.filter((ticket) =>
    ticket.items.some((item) =>
      item.kitchenStatus === "QUEUED" ||
      item.kitchenStatus === "PREPARING" ||
      item.kitchenStatus === "READY",
    ),
  ).length;

  return {
    tickets,
    isLoading,
    error,
    isRealtimeConnected,
    activeCount,
    now,
    updatingKeys,
    refresh: () => void refresh(undefined, true),
    advanceItem,
    advanceTicket,
  };
}


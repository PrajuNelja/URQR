import { useCallback, useEffect, useRef, useState } from "react";
import { useKitchenRealtime } from "./useKitchenRealtime";
import {
  KITCHEN_FALLBACK_POLL_INTERVAL_MS,
  KITCHEN_SESSION_STORAGE_KEY,
  KITCHEN_RECONCILE_INTERVAL_MS,
  getTicketErrorMessage,
  playKitchenChime,
} from "../Config/kitchenConfig";
import { KitchenTicketSchema, type KitchenTicket, type KitchenStatus } from "../Types/kitchen";
import type { KitchenStation } from "../Config/kitchenConfig";
import * as kitchenService from "../Services/kitchenService";

type ToastType = "success" | "info" | "warning";
const TAKEAWAY_READY_HOLD_MS = 3 * 60 * 1000;
const CANCELLED_TICKETS_STORAGE_PREFIX = "urqr-kds-cancelled-tickets:";

function getCancelledTicketsStorageKey() {
  try {
    const hotelId = localStorage.getItem("tenant_id");
    if (hotelId) return CANCELLED_TICKETS_STORAGE_PREFIX + hotelId;
    const rawSession = localStorage.getItem(KITCHEN_SESSION_STORAGE_KEY);
    if (!rawSession) return null;
    const session = JSON.parse(rawSession) as { hotelId?: unknown };
    return typeof session.hotelId === "string" && session.hotelId
      ? CANCELLED_TICKETS_STORAGE_PREFIX + session.hotelId
      : null;
  } catch {
    return null;
  }
}

function readPersistedCancelledTickets(): KitchenTicket[] {
  try {
    const key = getCancelledTicketsStorageKey();
    const raw = key ? localStorage.getItem(key) : null;
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((candidate) => {
      const parsed = KitchenTicketSchema.safeParse(candidate);
      return parsed.success && parsed.data.items.some(
        (item) => item.kitchenStatus === "CANCELLED" && Boolean(item.cancelReason),
      )
        ? [parsed.data]
        : [];
    });
  } catch {
    return [];
  }
}

function persistCancelledTickets(tickets: KitchenTicket[]) {
  try {
    const key = getCancelledTicketsStorageKey();
    if (!key) return;
    const byId = new Map<string, KitchenTicket>();
    tickets.forEach((ticket) => {
      if (ticket.items.some(
        (item) => item.kitchenStatus === "CANCELLED" && Boolean(item.cancelReason),
      )) {
        byId.set(ticket.id, ticket);
      }
    });
    if (byId.size > 0) {
      localStorage.setItem(key, JSON.stringify([...byId.values()]));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Keep the live board usable when browser storage is unavailable.
  }
}

function isCompletedTakeaway(ticket: KitchenTicket) {
  return ticket.orderType?.trim().toUpperCase() === "TAKEAWAY" &&
    ticket.items.length > 0 &&
    ticket.items.every((item) => item.kitchenStatus === "SERVED");
}

function asReadyTakeaway(ticket: KitchenTicket): KitchenTicket {
  return {
    ...ticket,
    kitchenStatus: "READY",
    items: ticket.items.map((item) => ({ ...item, kitchenStatus: "READY" })),
  };
}

interface KitchenCancellationEvent {
  eventId?: string;
  orderId: string;
  orderNumber?: string;
  itemId?: string;
  reason?: string;
  cancelledAt?: string;
}

type CancellationLane = "QUEUED" | "PREPARING" | "READY";

function asCancellationLane(status: KitchenStatus | undefined): CancellationLane | undefined {
  return status === "QUEUED" || status === "PREPARING" || status === "READY"
    ? status
    : undefined;
}

function parseKitchenCancellationEvent(value: unknown): KitchenCancellationEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const rawType = String(raw.type ?? raw.event ?? raw.eventType ?? "").toLowerCase();
  const payload = raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
    ? raw.payload as Record<string, unknown>
    : raw;
  const status = String(payload.status ?? raw.status ?? "").toUpperCase();
  const itemStatus = String(payload.itemKitchenStatus ?? payload.kitchenStatus ?? raw.itemKitchenStatus ?? "").toUpperCase();
  const itemId = typeof payload.itemId === "string" ? payload.itemId : undefined;
  const isItemCancellation = rawType === "order.item_cancelled" ||
    rawType === "order_item_cancelled" ||
    Boolean(itemId && itemStatus === "CANCELLED");
  const isOrderCancellation = rawType === "kitchen.order_cancelled" ||
    rawType === "kitchen_order_cancelled" ||
    ((rawType === "order.status_changed" || rawType === "order_status_changed") && status === "CANCELLED");
  if (!isItemCancellation && !isOrderCancellation) return null;

  const orderId = String(payload.orderId ?? payload.id ?? raw.orderId ?? raw.id ?? "");
  if (!orderId) return null;
  return {
    eventId: typeof raw.eventId === "string" ? raw.eventId : undefined,
    orderId,
    orderNumber: typeof payload.orderNumber === "string" ? payload.orderNumber : undefined,
    itemId,
    reason: typeof payload.reason === "string" ? payload.reason : undefined,
    cancelledAt: typeof (payload.cancelledAt ?? payload.updatedAt ?? payload.kitchenUpdatedAt) === "string"
      ? String(payload.cancelledAt ?? payload.updatedAt ?? payload.kitchenUpdatedAt)
      : undefined,
  };
}

function sameKitchenOrder(left: KitchenTicket, right: KitchenTicket) {
  return left.id === right.id;
}

function mergeCancelledKitchenTickets(fetched: KitchenTicket[], previous: KitchenTicket[]) {
  const merged = fetched.map((remote) => {
    const prior = previous.find((ticket) => ticket.id === remote.id);
    if (!prior) return remote;
    const cancelledItems = prior.items.filter(
      (item) => item.kitchenStatus === "CANCELLED" && Boolean(item.cancelReason),
    );
    if (cancelledItems.length === 0) return remote;
    const cancelledById = new Map(
      cancelledItems.filter((item) => item.id).map((item) => [item.id!, item]),
    );
    const items = remote.items.map((item) => {
      const cancelled = item.id ? cancelledById.get(item.id) : undefined;
      if (!cancelled) return item;
      cancelledById.delete(item.id!);
      return { ...item, ...cancelled };
    });
    items.push(...cancelledById.values());
    return {
      ...remote,
      items,
      cancelledMidPrep: prior.cancelledMidPrep ?? remote.cancelledMidPrep,
      cancelReason: prior.cancelReason ?? remote.cancelReason,
      cancelledAt: prior.cancelledAt ?? remote.cancelledAt,
    };
  });
  const preserved = previous.flatMap((ticket) => {
    if (merged.some((remote) => sameKitchenOrder(ticket, remote))) return [];
    if (ticket.cancelledMidPrep) return [ticket];
    const cancelledItems = ticket.items.filter(
      (item) => item.kitchenStatus === "CANCELLED" && Boolean(item.cancelReason),
    );
    return cancelledItems.length > 0
      ? [{ ...ticket, items: cancelledItems }]
      : [];
  });
  return [...merged, ...preserved];
}

export function useKitchenBoard(
  enabled: boolean,
  showToast: (message: string, type?: ToastType) => void,
  soundEnabled: boolean,
  station: KitchenStation = "ALL",
) {
  const [tickets, setTickets] = useState<KitchenTicket[]>(() => readPersistedCancelledTickets());
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isRealtimeConnected, setRealtimeConnected] = useState(false);
  const [updatingKeys, setUpdatingKeys] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(Date.now());
  const completedTakeawayHolds = useRef(new Map<string, {
    ticket: KitchenTicket;
    station: KitchenStation;
    expiresAt: number;
    timerId: number;
  }>());
  const currentTickets = useRef(tickets);
  const currentStation = useRef(station);
  const seenCancellationEventIds = useRef(new Set<string>());
  const requestInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const queuedRefreshTimer = useRef<number | undefined>(undefined);
  const boardActive = useRef(false);
  currentTickets.current = tickets;
  currentStation.current = station;

  const handleKitchenCancellation = useCallback((value?: unknown) => {
    const event = parseKitchenCancellationEvent(value);
    if (!event) return;
    if (event.eventId) {
      if (seenCancellationEventIds.current.has(event.eventId)) return;
      seenCancellationEventIds.current.add(event.eventId);
      if (seenCancellationEventIds.current.size > 500) {
        const oldest = seenCancellationEventIds.current.values().next().value;
        if (oldest) seenCancellationEventIds.current.delete(oldest);
      }
    }

    const matchesEvent = (ticket: KitchenTicket) =>
      ticket.id === event.orderId || ticket.orderId === event.orderId ||
      Boolean(event.orderNumber && ticket.orderNumber === event.orderNumber);
    const matchingTickets = currentTickets.current.filter(matchesEvent);
    if (matchingTickets.length === 0) return;
    const reason = event.reason?.trim() || "Cancelled by manager";
    const cancelledAt = event.cancelledAt ?? new Date().toISOString();
    let nextTickets: KitchenTicket[];

    if (event.itemId) {
      nextTickets = currentTickets.current.map((ticket) => {
        if (!matchesEvent(ticket) || !ticket.items.some((item) => item.id === event.itemId)) return ticket;
        const items = ticket.items.map((item) => {
          if (item.id !== event.itemId) return item;
          const originalStatus = item.kitchenStatus ?? ticket.kitchenStatus;
          return {
            ...item,
            kitchenStatus: "CANCELLED" as const,
            cancelledFromStatus: item.cancelledFromStatus ??
              asCancellationLane(originalStatus) ??
              asCancellationLane(ticket.kitchenStatus) ??
              "PREPARING",
            cancelReason: reason,
            cancelledAt,
          };
        });
        const allItemsCancelled = items.length > 0 && items.every((item) => item.kitchenStatus === "CANCELLED");
        return allItemsCancelled
          ? {
              ...ticket,
              status: "CANCELLED",
              cancelledMidPrep: ticket.kitchenStatus === "READY" ? "after_prep" : "mid_prep",
              cancelReason: reason,
              cancelledAt,
              items,
            }
          : { ...ticket, items };
      });
    } else {
      let hasInProgressTicket = false;
      nextTickets = currentTickets.current.flatMap((ticket) => {
        if (!matchesEvent(ticket)) return [ticket];
        const hasPreparedItem = ticket.kitchenStatus === "PREPARING" || ticket.kitchenStatus === "READY" ||
          ticket.items.some((item) => item.kitchenStatus === "PREPARING" || item.kitchenStatus === "READY");
        if (!hasPreparedItem) return [];
        hasInProgressTicket = true;
        const wasReady = ticket.kitchenStatus === "READY" ||
          ticket.items.some((item) => item.kitchenStatus === "READY");
        const cancelledMidPrep = wasReady ? "after_prep" : "mid_prep";
        const items = ticket.items.map((item) => {
          if (item.kitchenStatus === "SERVED") return item;
          const originalStatus = item.kitchenStatus ?? ticket.kitchenStatus;
          return {
            ...item,
            kitchenStatus: "CANCELLED" as const,
            cancelledFromStatus: item.cancelledFromStatus ??
              asCancellationLane(originalStatus) ??
              asCancellationLane(ticket.kitchenStatus) ??
              "PREPARING",
            cancelReason: reason,
            cancelledAt,
          };
        });
        return [{
          ...ticket,
          status: "CANCELLED",
          cancelledMidPrep,
          cancelReason: reason,
          cancelledAt,
          items,
        }];
      });
      if (!hasInProgressTicket) showToast("Order cancelled before preparation", "info");
    }

    currentTickets.current = nextTickets;
    persistCancelledTickets(nextTickets);
    setTickets(nextTickets);
  }, [showToast]);

  const holdCompletedTakeaway = useCallback((ticket: KitchenTicket, holdStation: KitchenStation) => {
    if (!isCompletedTakeaway(ticket)) return null;

    const existing = completedTakeawayHolds.current.get(ticket.id);
    if (existing) window.clearTimeout(existing.timerId);
    const expiresAt = Date.now() + TAKEAWAY_READY_HOLD_MS;
    const timerId = window.setTimeout(() => {
      const current = completedTakeawayHolds.current.get(ticket.id);
      if (!current || current.expiresAt !== expiresAt) return;
      completedTakeawayHolds.current.delete(ticket.id);
      setTickets((currentTickets) => currentTickets.filter((currentTicket) => currentTicket.id !== ticket.id));
    }, TAKEAWAY_READY_HOLD_MS);
    completedTakeawayHolds.current.set(ticket.id, {
      ticket: asReadyTakeaway(ticket),
      station: holdStation,
      expiresAt,
      timerId,
    });
    return asReadyTakeaway(ticket);
  }, []);

  useEffect(() => () => {
    for (const hold of completedTakeawayHolds.current.values()) {
      window.clearTimeout(hold.timerId);
    }
    completedTakeawayHolds.current.clear();
  }, []);

  const refresh = useCallback(async (signal?: AbortSignal, queueIfInFlight = false) => {
    if (signal?.aborted) return;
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
      const persistedTickets = readPersistedCancelledTickets();
      const previousTickets = mergeCancelledKitchenTickets(
        persistedTickets,
        currentTickets.current,
      );
      const mergedNext = mergeCancelledKitchenTickets(next, previousTickets);
      const fetchedIds = new Set(mergedNext.map((ticket) => ticket.id));
      const heldTickets: KitchenTicket[] = [];
      for (const [ticketId, hold] of completedTakeawayHolds.current) {
        if (hold.expiresAt <= Date.now() || fetchedIds.has(ticketId)) {
          window.clearTimeout(hold.timerId);
          completedTakeawayHolds.current.delete(ticketId);
          continue;
        }
        if (hold.station === requestedStation) heldTickets.push(hold.ticket);
      }
      const refreshedTickets = [...mergedNext, ...heldTickets];
      currentTickets.current = refreshedTickets;
      persistCancelledTickets(refreshedTickets);
      setTickets(refreshedTickets);
      setError("");
    } catch (fetchError) {
      if (!signal?.aborted) setError(getTicketErrorMessage(fetchError));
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
  }, []);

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
    setTickets([]);
    setError("");
    const controller = new AbortController();
    void refresh(controller.signal, true);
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
  }, [enabled, refresh, station]);

  useEffect(() => {
    if (!enabled) return;
    const interval = isRealtimeConnected
      ? KITCHEN_RECONCILE_INTERVAL_MS
      : KITCHEN_FALLBACK_POLL_INTERVAL_MS;
    const pollId = window.setInterval(() => void refresh(), interval);
    return () => window.clearInterval(pollId);
  }, [enabled, isRealtimeConnected, refresh]);

  const onRealtimeEvent = useCallback((event?: unknown) => {
    handleKitchenCancellation(event);
    void refresh(undefined, true);
  }, [handleKitchenCancellation, refresh]);

  // The connection hook owns connection lifecycle; its callback is kept stable to avoid reconnect loops.
  const { isRealtimeConnected: realtimeConnected } = useKitchenRealtime(enabled, onRealtimeEvent);
  useEffect(() => setRealtimeConnected(realtimeConnected), [realtimeConnected]);

  const replaceTicket = useCallback((updated: KitchenTicket) => {
    const prior = currentTickets.current.find((ticket) => ticket.id === updated.id);
    const mergedUpdated = prior ? mergeCancelledKitchenTickets([updated], [prior])[0] : updated;
    const completedTakeaway = holdCompletedTakeaway(mergedUpdated, currentStation.current);
    const next = currentTickets.current.filter((ticket) => ticket.id !== updated.id);
    if (completedTakeaway) {
      next.unshift(completedTakeaway);
    } else if (mergedUpdated.items.some((item) => item.kitchenStatus !== "SERVED" && item.kitchenStatus !== "CANCELLED") ||
      mergedUpdated.items.some((item) => item.kitchenStatus === "CANCELLED" && Boolean(item.cancelReason)) ||
      mergedUpdated.cancelledMidPrep) {
      next.unshift(mergedUpdated);
    }
    currentTickets.current = next;
    persistCancelledTickets(next);
    setTickets(next);
  }, [holdCompletedTakeaway]);

  const vanishCancelledItem = useCallback((ticketId: string, itemId: string) => {
    const ticket = currentTickets.current.find((candidate) => candidate.id === ticketId);
    if (!ticket?.items.some((item) => item.id === itemId && item.kitchenStatus === "CANCELLED")) return;
    const next = currentTickets.current.flatMap((current) => {
      if (current.id !== ticketId) return [current];
      const items = current.items.filter((item) => item.id !== itemId);
      const hasVisibleItems = items.some((item) => item.kitchenStatus !== "SERVED");
      return hasVisibleItems ? [{ ...current, items }] : [];
    });
    currentTickets.current = next;
    persistCancelledTickets(next);
    setTickets(next);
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
      else {
        holdCompletedTakeaway(updated, station);
        await refresh(undefined, true);
      }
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
  }, [holdCompletedTakeaway, refresh, replaceTicket, showToast, soundEnabled, station]);

  const advanceItem = useCallback(async (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => {
    const item = ticket.items.find((candidate) => candidate.id === itemId);
    if (!item || !item.id) return;
    const key = ticket.id + ":" + itemId;
    return withUpdatingKey(
      key,
      () => kitchenService.updateKitchenItemStatus(ticket.id, itemId, target),
      item.name + " moved to " + target.toLowerCase(),
    );
  }, [withUpdatingKey]);

  const advanceTicket = useCallback(async (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => {
    const eligible = ticket.items.filter((item) => item.kitchenStatus === from && Boolean(item.id));
    if (!eligible.length) return;
    const key = ticket.id + ":bulk";
    setUpdatingKeys((current) => new Set(current).add(key));
    try {
      // For a homogeneous ticket use the backend's ticket-level transition. Mixed tickets
      // advance only the items shown in this lane, so sibling lane items keep their status.
      const liveItems = ticket.items.filter((item) => item.kitchenStatus !== "SERVED" && item.kitchenStatus !== "CANCELLED");
      let updated = ticket;
      const hasCancelledItems = ticket.items.some((item) => item.kitchenStatus === "CANCELLED");
      if (station === "ALL" && !hasCancelledItems && liveItems.length === eligible.length) {
        updated = await kitchenService.updateKitchenTicketStatus(ticket.id, target);
      } else {
        for (const item of eligible) {
          if (!item.id) continue;
          updated = await kitchenService.updateKitchenItemStatus(ticket.id, item.id, target);
          if (station === "ALL") replaceTicket(updated);
        }
      }
      if (station === "ALL") replaceTicket(updated);
      else {
        holdCompletedTakeaway(updated, station);
        await refresh(undefined, true);
      }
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
  }, [holdCompletedTakeaway, refresh, replaceTicket, showToast, soundEnabled, station]);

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
    vanishCancelledItem,
  };
}


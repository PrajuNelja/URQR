import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useKitchenRealtime } from "./useKitchenRealtime";
import {
  KITCHEN_FALLBACK_POLL_INTERVAL_MS,
  KITCHEN_RECONCILE_INTERVAL_MS,
  getServicePoint,
  getTicketErrorMessage,
  playKitchenChime,
  playKitchenOrderAlert,
  primeKitchenAudio,
} from "../Config/kitchenConfig";
import type { KitchenCancelledAlert, KitchenTicket, KitchenStatus } from "../Types/kitchen";
import type { KitchenStation } from "../Config/kitchenConfig";
import * as kitchenService from "../Services/kitchenService";

type ToastType = "success" | "info" | "warning";
const PARCEL_READY_WINDOW_MS = 180000;
const PARCEL_READY_STORAGE_PREFIX = "urqr:kds:parcel-ready-since:v2:";
const PARCEL_READY_SNAPSHOT_PREFIX = "urqr:kds:parcel-ready-snapshot:v2:";
const CANCELLED_TICKETS_STORAGE_PREFIX = "urqr:kds:cancelled-tickets:v1:";

type PersistedCancelledTicket = { ticket: KitchenTicket; alert: KitchenCancelledAlert };

function readCancellationEvent(data: unknown): KitchenCancelledAlert | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as Record<string, unknown>;
  const payload = raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
    ? raw.payload as Record<string, unknown>
    : raw;
  const eventType = String(raw.type ?? raw.event ?? raw.eventType ?? "").toLowerCase();
  const status = String(payload.status ?? raw.status ?? "").toUpperCase();
  if (eventType !== "kitchen.order_cancelled" && !(eventType === "order.status_changed" && status === "CANCELLED")) {
    return null;
  }
  const orderId = String(payload.orderId ?? payload.id ?? raw.orderId ?? raw.id ?? "");
  if (!orderId) return null;
  const orderNumber = String(payload.orderNumber ?? raw.orderNumber ?? orderId);
  return {
    orderId,
    orderNumber,
    reason: typeof payload.reason === "string" ? payload.reason : undefined,
    cancelledAt: typeof payload.kitchenUpdatedAt === "string"
      ? payload.kitchenUpdatedAt
      : typeof payload.cancelledAt === "string"
        ? payload.cancelledAt
        : new Date().toISOString(),
    eventId: typeof raw.eventId === "string" ? raw.eventId : undefined,
  };
}

function readCreatedOrderId(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const raw = data as Record<string, unknown>;
  const payload = raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
    ? raw.payload as Record<string, unknown>
    : raw;
  const eventType = String(raw.type ?? raw.event ?? raw.eventType ?? "").toLowerCase();
  if (eventType !== "kitchen.order_created" && eventType !== "order.created") return null;
  const orderId = String(payload.orderId ?? payload.id ?? raw.orderId ?? raw.id ?? "");
  return orderId || null;
}

function cancelledTicketsStorageKey(tenantId: string | undefined, station: KitchenStation) {
  return `${CANCELLED_TICKETS_STORAGE_PREFIX}${tenantId ?? "default"}:${station}`;
}

function readCancelledTickets(tenantId: string | undefined, station: KitchenStation): PersistedCancelledTicket[] {
  try {
    const raw = window.localStorage.getItem(cancelledTicketsStorageKey(tenantId, station));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed as PersistedCancelledTicket[] : [];
  } catch {
    return [];
  }
}

function writeCancelledTickets(
  tenantId: string | undefined,
  station: KitchenStation,
  tickets: PersistedCancelledTicket[],
) {
  try {
    const key = cancelledTicketsStorageKey(tenantId, station);
    if (tickets.length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(tickets));
  } catch {
    // The in-memory cancelled ticket remains visible if storage is unavailable.
  }
}

type ParcelReadySnapshot = { readySince: number; ticket: KitchenTicket };

function getParcelServerReadySince(ticket: KitchenTicket): number | undefined {
  if (ticket.kitchenStatus === "READY" || ticket.kitchenStatus === "SERVED") {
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
  if (ticket.kitchenStatus !== "READY" && ticket.kitchenStatus !== "SERVED") return;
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
  tenantId?: string,
  role?: string,
) {
  const [tickets, setTickets] = useState<KitchenTicket[]>(() =>
    enabled
      ? [...readCachedTickets(station), ...readCancelledTickets(tenantId, station).map((entry) => entry.ticket)]
          .filter((ticket, index, all) => all.findIndex((candidate) => candidate.id === ticket.id) === index)
      : [],
  );
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isRealtimeConnected, setRealtimeConnected] = useState(false);
  const [updatingKeys, setUpdatingKeys] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(Date.now());
  const [parcelReadySinceByTicket, setParcelReadySinceByTicket] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [cancelledAlert, setCancelledAlert] = useState<KitchenCancelledAlert | null>(() =>
    (() => {
      const stored = readCancelledTickets(tenantId, station);
      return stored[stored.length - 1]?.alert ?? null;
    })(),
  );
  const currentTickets = useRef(tickets);
  const currentStation = useRef(station);
  const soundEnabledRef = useRef(soundEnabled);
  const incomingOrderStationRef = useRef(station);
  const hasIncomingOrderBaselineRef = useRef(tickets.some((ticket) =>
    ticket.kitchenStatus !== "SERVED" && ticket.kitchenStatus !== "CANCELLED",
  ));
  const seenIncomingOrderIdsRef = useRef(new Set(tickets
    .filter((ticket) => ticket.kitchenStatus !== "SERVED" && ticket.kitchenStatus !== "CANCELLED")
    .map((ticket) => ticket.id)));
  const pendingIncomingOrderIdsRef = useRef(new Set<string>());
  const incomingAlertTimersRef = useRef(new Set<number>());
  const requestInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const queuedRefreshTimer = useRef<number | undefined>(undefined);
  const boardActive = useRef(false);
  const seenCancellationEventIds = useRef(new Set<string>());
  currentTickets.current = tickets;
  currentStation.current = station;
  soundEnabledRef.current = soundEnabled;

  const notifyIncomingOrders = useCallback((incomingTickets: KitchenTicket[], requestedStation: KitchenStation) => {
    const liveTickets = incomingTickets.filter((ticket) =>
      ticket.status?.toUpperCase() !== "CANCELLED" &&
      ticket.kitchenStatus !== "SERVED" &&
      ticket.kitchenStatus !== "CANCELLED" &&
      ticket.items.some((item) => {
        const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
        return itemStatus !== "SERVED" && itemStatus !== "CANCELLED";
      }),
    );

    if (incomingOrderStationRef.current !== requestedStation) {
      incomingOrderStationRef.current = requestedStation;
      seenIncomingOrderIdsRef.current = new Set(liveTickets.map((ticket) => ticket.id));
      hasIncomingOrderBaselineRef.current = true;
      const pendingTickets = liveTickets.filter((ticket) => pendingIncomingOrderIdsRef.current.has(ticket.id));
      for (const ticket of incomingTickets) pendingIncomingOrderIdsRef.current.delete(ticket.id);
      if (soundEnabledRef.current) {
        pendingTickets.forEach((_, index) => {
          const timerId = window.setTimeout(() => {
            incomingAlertTimersRef.current.delete(timerId);
            if (soundEnabledRef.current) playKitchenOrderAlert();
          }, index * 1250);
          incomingAlertTimersRef.current.add(timerId);
        });
      }
      return;
    }
    if (!hasIncomingOrderBaselineRef.current) {
      seenIncomingOrderIdsRef.current = new Set(liveTickets.map((ticket) => ticket.id));
      hasIncomingOrderBaselineRef.current = true;
      const pendingTickets = liveTickets.filter((ticket) => pendingIncomingOrderIdsRef.current.has(ticket.id));
      for (const ticket of incomingTickets) pendingIncomingOrderIdsRef.current.delete(ticket.id);
      if (soundEnabledRef.current) {
        pendingTickets.forEach((_, index) => {
          const timerId = window.setTimeout(() => {
            incomingAlertTimersRef.current.delete(timerId);
            if (soundEnabledRef.current) playKitchenOrderAlert();
          }, index * 1250);
          incomingAlertTimersRef.current.add(timerId);
        });
      }
      return;
    }

    const newTickets = liveTickets.filter((ticket) =>
      pendingIncomingOrderIdsRef.current.has(ticket.id) || !seenIncomingOrderIdsRef.current.has(ticket.id),
    );
    for (const ticket of liveTickets) {
      seenIncomingOrderIdsRef.current.add(ticket.id);
      pendingIncomingOrderIdsRef.current.delete(ticket.id);
    }
    if (!soundEnabledRef.current || newTickets.length === 0) return;

    newTickets.forEach((_, index) => {
      const timerId = window.setTimeout(() => {
        incomingAlertTimersRef.current.delete(timerId);
        if (soundEnabledRef.current) playKitchenOrderAlert();
      }, index * 1250);
      incomingAlertTimersRef.current.add(timerId);
    });
  }, []);

  useEffect(() => () => {
    for (const timerId of incomingAlertTimersRef.current) window.clearTimeout(timerId);
    incomingAlertTimersRef.current.clear();
  }, []);

  useEffect(() => {
    const unlockAudio = () => {
      primeKitchenAudio();
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
    };
  }, []);

  useEffect(() => {
    const readyParcelIds = tickets
      .filter((ticket) =>
        getServicePoint(ticket) === "PARCEL" &&
        (ticket.kitchenStatus === "READY" || ticket.kitchenStatus === "SERVED"),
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
      if (ticket.kitchenStatus !== "READY" && ticket.kitchenStatus !== "SERVED") return [ticket];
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
      const fetched = await kitchenService.fetchKitchenOrders(signal, requestedStation);
      if (signal?.aborted || requestedStation !== currentStation.current) return;
      const cancelled = readCancelledTickets(tenantId, requestedStation);
      const next = [...cancelled.map((entry) => entry.ticket), ...fetched]
        .filter((ticket, index, all) => all.findIndex((candidate) => candidate.id === ticket.id) === index);
      notifyIncomingOrders(fetched, requestedStation);
      currentTickets.current = next;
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
  }, [isOnline, notifyIncomingOrders, tenantId]);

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
    const cancelled = readCancelledTickets(tenantId, station);
    const cached = [...cancelled.map((entry) => entry.ticket), ...readCachedTickets(station)]
        .filter((ticket, index, all) => all.findIndex((candidate) => candidate.id === ticket.id) === index);
    if (cancelled.length > 0) setCancelledAlert(cancelled[cancelled.length - 1]?.alert ?? null);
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
  }, [enabled, isOnline, refresh, station, tenantId]);

  useEffect(() => {
    if (!enabled || !isOnline) return;
    const interval = isRealtimeConnected
      ? KITCHEN_RECONCILE_INTERVAL_MS
      : KITCHEN_FALLBACK_POLL_INTERVAL_MS;
    const pollId = window.setInterval(() => void refresh(), interval);
    return () => window.clearInterval(pollId);
  }, [enabled, isOnline, isRealtimeConnected, refresh]);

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

  const persistCancelled = useCallback((nextTickets: KitchenTicket[]) => {
    const persisted = nextTickets.flatMap((ticket) => {
      if (!ticket.cancelledMidPrep || !ticket.items.some((item) => item.kitchenStatus === "CANCELLED")) return [];
      const alert: KitchenCancelledAlert = {
        orderId: ticket.id,
        orderNumber: ticket.orderNumber,
        reason: ticket.cancelReason ?? undefined,
        cancelledAt: ticket.cancelledAt ?? new Date().toISOString(),
      };
      return [{ ticket, alert }];
    });
    writeCancelledTickets(tenantId, station, persisted);
  }, [station, tenantId]);

  const handleOrderCancelled = useCallback((alert: KitchenCancelledAlert) => {
    if (alert.eventId && seenCancellationEventIds.current.has(alert.eventId)) return;
    if (alert.eventId) seenCancellationEventIds.current.add(alert.eventId);
    const existing = currentTickets.current.find((ticket) =>
      ticket.id === alert.orderId || ticket.orderNumber === alert.orderNumber,
    );
    if (!existing) return;

    const hasPreparedItem = existing.items.some((item) => {
      const status = item.kitchenStatus ?? existing.kitchenStatus;
      return status === "PREPARING" || status === "READY";
    });
    if (existing.kitchenStatus === "QUEUED" && !hasPreparedItem) {
      const next = currentTickets.current.filter((ticket) => ticket.id !== existing.id);
      currentTickets.current = next;
      setTickets(next);
      persistCancelled(next);
      showToast(`Order #${existing.orderNumber} cancelled before prep and removed from the queue`, "info");
      return;
    }

    const cancelStage = existing.kitchenStatus === "READY" ? "after_prep" : "mid_prep";
    const reason = alert.reason?.trim() || (cancelStage === "mid_prep"
      ? "Stop cooking immediately · Voided at POS"
      : "Order cancelled after prep · Recall from pass");
    const cancelledAt = alert.cancelledAt || new Date().toISOString();
    const cancelledTicket: KitchenTicket = {
      ...existing,
      status: "CANCELLED",
      cancelledMidPrep: cancelStage,
      cancelReason: reason,
      cancelledAt,
      items: existing.items.map((item) => {
        const itemStatus = item.kitchenStatus ?? existing.kitchenStatus;
        if (itemStatus === "SERVED" || itemStatus === "CANCELLED") return item;
        return {
          ...item,
          kitchenStatus: "CANCELLED" as const,
          cancelledFromStatus: itemStatus === "QUEUED"
            ? "QUEUED"
            : itemStatus === "READY"
              ? "READY"
              : "PREPARING",
          cancelReason: item.cancelReason?.trim() || reason,
          cancelledAt: item.cancelledAt ?? cancelledAt,
        };
      }),
    };
    const next = currentTickets.current.map((ticket) => ticket.id === existing.id ? cancelledTicket : ticket);
    currentTickets.current = next;
    setTickets(next);
    persistCancelled(next);
    setCancelledAlert({ ...alert, orderId: existing.id, orderNumber: existing.orderNumber, reason, cancelledAt });
  }, [persistCancelled, showToast]);

  const vanishCancelledItem = useCallback((ticketId: string, itemId: string) => {
    if (role?.trim().toUpperCase().replace(/^ROLE_/, "") !== "COOK") return;
    const next = currentTickets.current.flatMap((ticket) => {
      if (ticket.id !== ticketId || !ticket.cancelledMidPrep) return [ticket];
      const items = ticket.items.filter((item) => !(item.id === itemId && item.kitchenStatus === "CANCELLED"));
      return items.some((item) => item.kitchenStatus === "CANCELLED") ? [{ ...ticket, items }] : [];
    });
    currentTickets.current = next;
    setTickets(next);
    persistCancelled(next);
    setCancelledAlert((current) => current?.orderId === ticketId
      && !next.some((ticket) => ticket.id === ticketId && ticket.items.some((item) => item.kitchenStatus === "CANCELLED"))
      ? null
      : current);
  }, [persistCancelled, role]);

  const vanishAllCancelledItems = useCallback((ticketId: string) => {
    if (role?.trim().toUpperCase().replace(/^ROLE_/, "") !== "COOK") return;
    const next = currentTickets.current.flatMap((ticket) => {
      if (ticket.id !== ticketId || !ticket.cancelledMidPrep) return [ticket];
      const items = ticket.items.filter((item) => item.kitchenStatus !== "CANCELLED");
      return items.some((item) => item.kitchenStatus === "CANCELLED") ? [{ ...ticket, items }] : [];
    });
    currentTickets.current = next;
    setTickets(next);
    persistCancelled(next);
    setCancelledAlert((current) => current?.orderId === ticketId ? null : current);
  }, [persistCancelled, role]);

  const onRealtimeEvent = useCallback((event?: unknown) => {
    const cancelled = readCancellationEvent(event);
    if (cancelled) {
      pendingIncomingOrderIdsRef.current.delete(cancelled.orderId);
      handleOrderCancelled(cancelled);
      return;
    }
    const createdOrderId = readCreatedOrderId(event);
    if (createdOrderId) pendingIncomingOrderIdsRef.current.add(createdOrderId);
    if (isOnline) void refresh(undefined, true);
  }, [handleOrderCancelled, isOnline, refresh]);

  // The connection hook owns connection lifecycle; its callback is kept stable to avoid reconnect loops.
  const { isRealtimeConnected: realtimeConnected } = useKitchenRealtime(enabled && isOnline, onRealtimeEvent);
  useEffect(() => setRealtimeConnected(realtimeConnected), [realtimeConnected]);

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

  const searchedTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return visibleTickets;
    return visibleTickets.filter((ticket) =>
      ticket.orderNumber.toLowerCase().includes(query) ||
      [ticket.tableLabel, ticket.tableCode, ticket.chairCode, ticket.customerName, ticket.waiterName]
        .some((value) => value?.toLowerCase().includes(query)) ||
      ticket.items.some((item) =>
        item.name.toLowerCase().includes(query) ||
        item.station?.toLowerCase().includes(query) ||
        item.notes?.toLowerCase().includes(query) ||
        item.cancelReason?.toLowerCase().includes(query) ||
        item.addons?.some((addon) => addon.toLowerCase().includes(query)),
      ),
    );
  }, [searchQuery, visibleTickets]);

  const activeCount = searchedTickets.filter((ticket) =>
    ticket.items.some((item) =>
      item.kitchenStatus === "QUEUED" ||
      item.kitchenStatus === "PREPARING" ||
      item.kitchenStatus === "READY",
    ),
  ).length;

  return {
    tickets: searchedTickets,
    isLoading,
    error,
    isRealtimeConnected,
    activeCount,
    now,
    updatingKeys,
    refresh: () => void refresh(undefined, true),
    advanceItem,
    advanceTicket,
    searchQuery,
    setSearchQuery,
    cancelledAlert,
    dismissCancelledAlert: () => setCancelledAlert(null),
    vanishCancelledItem,
    vanishAllCancelledItems,
  };
}


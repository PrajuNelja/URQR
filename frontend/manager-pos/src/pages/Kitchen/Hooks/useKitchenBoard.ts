import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import { getOrders } from "../../Table_Management/Components/Dashboard/ordersApi";
import type { OrderView } from "../../Table_Management/Types/Orders";
import {
  fetchKitchenOrders,
  isKitchenApiError,
  updateKitchenItemStatus,
  updateKitchenStatus,
} from "../kitchenApi";
import {
  KitchenStationSchema,
  NEXT_KITCHEN_STATUS,
  type KitchenCancelledAlert,
  type KitchenDisplayTicket,
  type KitchenRealtimeTicketEvent,
  type KitchenStation,
  type KitchenStatus,
  type KitchenToastState,
} from "./kitchenTypes";
import { playKitchenChime, playKitchenOrderAlert, primeKitchenAudio } from "./kitchenChime";

const MAX_SEEN_EVENT_IDS = 500;
const PARCEL_READY_WINDOW_MS = 180000;
const TAKEAWAY_SERVED_HOLD_MS = PARCEL_READY_WINDOW_MS;
const FALLBACK_STAGE_STORAGE_PREFIX = "urqr:kds:fallback-stage:";
const PARCEL_READY_STORAGE_PREFIX = "urqr:kds:parcel-ready-since:v2:";
const PARCEL_READY_SNAPSHOT_PREFIX = "urqr:kds:parcel-ready-snapshot:v2:";
const BOARD_CACHE_STORAGE_PREFIX = "urqr:kds:board-cache:v1:";
export const KITCHEN_STATION_STORAGE_KEY = "urqr:kds:station";

type ParcelReadySnapshot = { readySince: number; ticket: KitchenDisplayTicket };

function parcelReadySnapshotKey(tenantId: string | null, station: KitchenStation): string {
  return `${PARCEL_READY_SNAPSHOT_PREFIX}${tenantId ?? "default"}:${station}`;
}

function readParcelReadySnapshots(
  tenantId: string | null,
  station: KitchenStation,
): Record<string, ParcelReadySnapshot> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(parcelReadySnapshotKey(tenantId, station));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, ParcelReadySnapshot> : {};
  } catch {
    return {};
  }
}

function storeParcelReadySnapshot(
  tenantId: string | null,
  station: KitchenStation,
  ticket: KitchenDisplayTicket,
  readySince: number,
): void {
  if (typeof window === "undefined") return;
  const readyItems = ticket.items
    .filter((item) => ["READY", "SERVED"].includes(item.kitchenStatus ?? ticket.kitchenStatus))
    .map((item) => ({ ...item, kitchenStatus: "READY" as const }));
  if (readyItems.length === 0) return;
  try {
    const snapshots = readParcelReadySnapshots(tenantId, station);
    const pickupHoldItemIds = ticket.items.flatMap((item) =>
      (item.kitchenStatus ?? ticket.kitchenStatus) === "SERVED"
        ? [item.uiKey ?? item.id].filter((id): id is string => Boolean(id))
        : [],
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
    window.localStorage.setItem(parcelReadySnapshotKey(tenantId, station), JSON.stringify(snapshots));
  } catch {
    // Keep the in-memory ticket visible when browser storage is unavailable.
  }
}

function readCachedBoardTickets(
  tenantId: string | null,
  station: KitchenStation,
): KitchenDisplayTicket[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(
      `${BOARD_CACHE_STORAGE_PREFIX}${tenantId ?? "default"}:${station}`,
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as KitchenDisplayTicket[]) : [];
  } catch {
    return [];
  }
}

function writeCachedBoardTickets(
  tenantId: string | null,
  station: KitchenStation,
  tickets: KitchenDisplayTicket[],
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${BOARD_CACHE_STORAGE_PREFIX}${tenantId ?? "default"}:${station}`,
      JSON.stringify(tickets),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function readPersistedKitchenStation(): KitchenStation {
  if (typeof window === "undefined") return "ALL";
  try {
    const raw = window.localStorage.getItem(KITCHEN_STATION_STORAGE_KEY);
    if (!raw) return "ALL";
    const parsed = KitchenStationSchema.safeParse(raw.trim().toUpperCase());
    return parsed.success ? parsed.data : "ALL";
  } catch {
    return "ALL";
  }
}

function persistKitchenStation(station: KitchenStation): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KITCHEN_STATION_STORAGE_KEY, station);
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export const KITCHEN_ACTION_FORBIDDEN_MESSAGE =
  "You are not allowed to perform this action. Only COOK accounts can update kitchen orders.";
export const KITCHEN_SERVE_FORBIDDEN_MESSAGE =
  "Only WAITER accounts can mark kitchen items as served.";

function isCookRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.trim().toUpperCase();
  return normalized === "COOK" || normalized === "ROLE_COOK";
}

function isReadOnlyKitchenRole(role?: string | null): boolean {
  if (!role) return false;
  return !isCookRole(role);
}

function getItemUiKey(
  ticketId: string,
  item: { id?: string; uiKey?: string; name: string },
  index: number,
): string {
  return item.uiKey ?? item.id ?? `${ticketId}-${item.name}-${index}`;
}

function isLiveKitchenOrder(ticket: KitchenDisplayTicket): boolean {
  if (
    ticket.cancelledMidPrep ||
    ticket.kitchenStatus === "CANCELLED" ||
    ticket.kitchenStatus === "SERVED" ||
    ticket.status?.toUpperCase() === "CANCELLED"
  ) return false;
  return ticket.items.some((item) => {
    const status = item.kitchenStatus ?? ticket.kitchenStatus;
    return status !== "SERVED" && status !== "CANCELLED";
  });
}

type FallbackStageRecord = Record<
  string,
  { kitchenStatus: KitchenStatus; kitchenUpdatedAt: string }
>;

function isMissingKitchenEndpointError(error: unknown): boolean {
  return (
    isKitchenApiError(error) &&
    (error.status === 404 || error.status === 500)
  );
}

function getFallbackKey(tenantId: string | null): string {
  return tenantId ?? "default";
}

const fallbackActiveTenants = new Set<string>();

function readFallbackStageMap(tenantId: string | null): FallbackStageRecord {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(
      `${FALLBACK_STAGE_STORAGE_PREFIX}${getFallbackKey(tenantId)}`,
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as FallbackStageRecord)
      : {};
  } catch {
    return {};
  }
}

function saveFallbackStageEntry(
  tenantId: string | null,
  ticketId: string,
  kitchenStatus: KitchenStatus,
  kitchenUpdatedAt: string,
): void {
  if (typeof window === "undefined") return;
  try {
    const map = readFallbackStageMap(tenantId);
    map[ticketId] = { kitchenStatus, kitchenUpdatedAt };
    window.sessionStorage.setItem(
      `${FALLBACK_STAGE_STORAGE_PREFIX}${getFallbackKey(tenantId)}`,
      JSON.stringify(map),
    );
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function mapOrderViewToKitchenTicket(
  order: OrderView,
  stageMap: FallbackStageRecord,
): KitchenDisplayTicket | null {
  if (order.status === "CANCELLED" || order.items.length === 0) {
    return null;
  }
  const override = stageMap[order.id];
  const orderKitchenStatus = (order as OrderView & { kitchenStatus?: KitchenStatus }).kitchenStatus;
  const resolvedKitchenStatus: KitchenStatus =
    override?.kitchenStatus ?? orderKitchenStatus ?? "QUEUED";
  if (resolvedKitchenStatus === "SERVED") {
    return null;
  }
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    kitchenStatus: resolvedKitchenStatus,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    kitchenUpdatedAt: override?.kitchenUpdatedAt ?? order.updatedAt,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
    })),
  };
}

export interface UseKitchenBoardOptions {
  initialTickets?: KitchenDisplayTicket[];
  initialCancelledAlert?: KitchenCancelledAlert | null;
  initialStation?: KitchenStation;
  tickIntervalMs?: number;
  pollingIntervalMs?: number;
  enableApi?: boolean;
  soundEnabled?: boolean;
  onFetchOrders?: (
    signal?: AbortSignal,
    station?: KitchenStation,
  ) => Promise<KitchenDisplayTicket[]>;
  onUpdateStatus?: (
    ticketId: string,
    nextStatus: KitchenStatus,
  ) => Promise<KitchenDisplayTicket | void>;
  onUpdateItemStatus?: (
    ticketId: string,
    itemId: string,
    nextStatus: KitchenStatus,
  ) => Promise<KitchenDisplayTicket | void>;
}

export interface KitchenBoardGroups {
  QUEUED: KitchenDisplayTicket[];
  PREPARING: KitchenDisplayTicket[];
  READY: KitchenDisplayTicket[];
  SERVED: KitchenDisplayTicket[];
}

function isConflictError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as Record<string, unknown>;
  if (record.status === 409 || record.code === "CONFLICT") return true;
  if (record.response && typeof record.response === "object") {
    const response = record.response as Record<string, unknown>;
    if (response.status === 409) return true;
  }
  return false;
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as Record<string, unknown>;
  return record.name === "AbortError" || record.name === "CanceledError";
}

function getErrorMessage(error: unknown, orderNumber?: string): string {
  if (isConflictError(error)) {
    return orderNumber
      ? `Order #${orderNumber} was updated elsewhere (409 Conflict). Ticket reverted.`
      : "Order state changed elsewhere (409 Conflict). Please refresh.";
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return orderNumber
    ? `Unable to update Order #${orderNumber}. Please try again.`
    : "Unable to load kitchen orders. Please try again.";
}

function recordBoardEventId(seenSet: Set<string>, eventId?: string): boolean {
  if (!eventId) return false;
  if (seenSet.has(eventId)) return true;
  if (seenSet.size >= MAX_SEEN_EVENT_IDS) {
    const oldest = seenSet.values().next().value;
    if (oldest !== undefined) {
      seenSet.delete(oldest);
    }
  }
  seenSet.add(eventId);
  return false;
}

function isParcelTicket(ticket: KitchenDisplayTicket): boolean {
  return ["TAKEAWAY", "PARCEL"].includes(ticket.orderType?.trim().toUpperCase() ?? "") || (
    !ticket.chairCode?.trim() &&
    !ticket.tableLabel?.trim() &&
    !ticket.tableCode?.trim() &&
    !ticket.tableNumber?.trim()
  );
}

function getParcelServerReadySince(ticket: KitchenDisplayTicket): number | undefined {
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

function rememberParcelReadyTicket(
  ticket: KitchenDisplayTicket,
  tenantId: string | null,
  station: KitchenStation,
): void {
  if (!isParcelTicket(ticket)) return;
  if (ticket.kitchenStatus !== "READY" && ticket.kitchenStatus !== "SERVED") return;
  const serverTimestamp = Date.parse(ticket.kitchenUpdatedAt ?? ticket.updatedAt ?? "");
  const readySince = getParcelReadySince(ticket.id) ?? (Number.isFinite(serverTimestamp) ? serverTimestamp : Date.now());
  storeParcelReadySince(ticket.id, readySince);
  storeParcelReadySnapshot(tenantId, station, ticket, readySince);
}

function restoreParcelReadySnapshots(
  fetched: KitchenDisplayTicket[],
  tenantId: string | null,
  station: KitchenStation,
  now: number,
): KitchenDisplayTicket[] {
  const restored = [...fetched];
  for (const [ticketId, snapshot] of Object.entries(readParcelReadySnapshots(tenantId, station))) {
    if (now - snapshot.readySince >= PARCEL_READY_WINDOW_MS) continue;
    const index = restored.findIndex((ticket) => ticket.id === ticketId);
    const ticket = index >= 0 ? restored[index] : undefined;
    if (ticket && ticket.kitchenStatus !== "READY" && ticket.kitchenStatus !== "SERVED") continue;
    const heldItemIds: string[] = [];
    const currentItemsById = new Map(ticket?.items.filter((item) => item.id).map((item) => [item.id!, item] as const) ?? []);
    const heldItems = snapshot.ticket.items.flatMap((savedItem) => {
      const currentItem = savedItem.id ? currentItemsById.get(savedItem.id) : undefined;
      if (currentItem && currentItem.kitchenStatus !== "SERVED") return [];
      const heldItemKey = savedItem.uiKey ?? savedItem.id;
      if (heldItemKey && (currentItem?.kitchenStatus === "SERVED" || !ticket)) {
        heldItemIds.push(heldItemKey);
      }
      return [{ ...savedItem, kitchenStatus: "READY" as const }];
    });
    if (heldItems.length === 0) continue;
    if (ticket) {
      restored[index] = {
        ...ticket,
        items: [...ticket.items.filter((item) => item.kitchenStatus !== "SERVED"), ...heldItems],
        parcelReadySince: snapshot.readySince,
        parcelPickupHoldItemIds: heldItemIds,
      };
    } else {
      restored.push({
        ...snapshot.ticket,
        parcelReadySince: snapshot.readySince,
        parcelPickupHoldItemIds: heldItemIds,
      });
    }
  }
  return restored;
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

function clearParcelReadySince(ticketId: string): void {
  try {
    window.localStorage.removeItem(`${PARCEL_READY_STORAGE_PREFIX}${ticketId}`);
  } catch {
    // Ignore browser storage restrictions.
  }
}

/**
 * Hardened board state hook for Kitchen Display System:
 * - Fetches live tickets from `fetchKitchenOrders()` on mount & reconnect when authenticated
 * - Optimistic transitions via `updateKitchenStatus()` with 409 Conflict rollback
 * - Stage-based Mid-Prep Cancel Alert Rules (silent remove for QUEUED; lock + Acknowledge & Discard for PREPARING/READY)
 * - Live action & 4.5s Undo toast notifications
 */
export function useKitchenBoard({
  initialTickets,
  initialCancelledAlert = null,
  initialStation,
  tickIntervalMs = 1000,
  pollingIntervalMs = 10000,
  enableApi,
  soundEnabled = true,
  onFetchOrders,
  onUpdateStatus,
  onUpdateItemStatus,
}: UseKitchenBoardOptions = {}) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.tenantId);
  const userRole = useAuthStore((state) => state.user?.role);
  const userKitchenStation = useAuthStore((state) => state.user?.kitchenStation);
  const centrifugoStatus = useCentrifugoStore((state) => state.status);
  const shouldUseLiveApi =
    enableApi ?? (Boolean(accessToken) && initialTickets === undefined);

  const lockedCookStation = useMemo<KitchenStation | null>(() => {
    if (!isCookRole(userRole) || !userKitchenStation) {
      return null;
    }
    const parsed = KitchenStationSchema.safeParse(
      userKitchenStation.trim().toUpperCase(),
    );
    if (!parsed.success || parsed.data === "ALL") {
      return null;
    }
    return parsed.data;
  }, [userKitchenStation, userRole]);

  const [selectedStationState, setSelectedStationState] = useState<KitchenStation>(
    () => initialStation ?? lockedCookStation ?? readPersistedKitchenStation(),
  );
  const selectedStation = lockedCookStation ?? selectedStationState;
  const isStationLocked = lockedCookStation !== null;

  const setSelectedStation = useCallback(
    (nextStation: string) => {
      if (lockedCookStation !== null) {
        return;
      }
      const parsed = KitchenStationSchema.safeParse(
        nextStation.trim().toUpperCase(),
      );
      const resolved: KitchenStation = parsed.success ? parsed.data : "ALL";
      persistKitchenStation(resolved);
      setSelectedStationState(resolved);
    },
    [lockedCookStation],
  );

  const liveFetchWithFallback = useCallback(
    async (
      signal?: AbortSignal,
      station: KitchenStation = selectedStation,
    ): Promise<KitchenDisplayTicket[]> => {
      const tenantKey = getFallbackKey(tenantId);
      try {
        const liveTickets = await fetchKitchenOrders(signal, station);
        fallbackActiveTenants.delete(tenantKey);
        writeCachedBoardTickets(tenantId, station, liveTickets);
        return liveTickets;
      } catch (primaryError) {
        if (!isMissingKitchenEndpointError(primaryError)) {
          throw primaryError;
        }
        try {
          const firstPage = await getOrders(
            { page: 0, size: 100, sort: "createdAt,desc" },
            signal,
          );
          const allOrders = [...firstPage.content];
          const maxFallbackPages = Math.min(firstPage.totalPages ?? 1, 5);
          for (let nextPage = 1; nextPage < maxFallbackPages; nextPage += 1) {
            const extra = await getOrders(
              { page: nextPage, size: 100, sort: "createdAt,desc" },
              signal,
            );
            allOrders.push(...extra.content);
          }
          fallbackActiveTenants.add(tenantKey);
          const stageMap = readFallbackStageMap(tenantId);
          return allOrders
            .map((order) => mapOrderViewToKitchenTicket(order, stageMap))
            .filter((ticket): ticket is KitchenDisplayTicket => ticket !== null);
        } catch {
          throw primaryError;
        }
      }
    },
    [selectedStation, tenantId],
  );

  const liveUpdateWithFallback = useCallback(
    async (
      ticketId: string,
      nextStatus: KitchenStatus,
    ): Promise<KitchenDisplayTicket | void> => {
      const tenantKey = getFallbackKey(tenantId);
      if (fallbackActiveTenants.has(tenantKey)) {
        saveFallbackStageEntry(
          tenantId,
          ticketId,
          nextStatus,
          new Date().toISOString(),
        );
        return undefined;
      }

      try {
        return await updateKitchenStatus(ticketId, nextStatus);
      } catch (primaryError) {
        if (!isMissingKitchenEndpointError(primaryError)) {
          throw primaryError;
        }
        fallbackActiveTenants.add(tenantKey);
        saveFallbackStageEntry(
          tenantId,
          ticketId,
          nextStatus,
          new Date().toISOString(),
        );
        return undefined;
      }
    },
    [tenantId],
  );

  const resolvedFetchOrders = onFetchOrders ?? (shouldUseLiveApi ? liveFetchWithFallback : undefined);
  const resolvedUpdateStatus =
    onUpdateStatus ?? (enableApi ?? Boolean(accessToken) ? liveUpdateWithFallback : undefined);
  const resolvedUpdateItemStatus =
    onUpdateItemStatus ?? (shouldUseLiveApi ? updateKitchenItemStatus : undefined);

  const [tickets, setTickets] = useState<KitchenDisplayTicket[]>(
    initialTickets ?? [],
  );
  const [itemStagesByTicket, setItemStagesByTicket] = useState<
    Record<string, Record<string, KitchenStatus>>
  >({});
  const [searchQuery, setSearchQuery] = useState("");
  const [isServedDrawerOpen, setIsServedDrawerOpen] = useState(false);
  const [cancelledAlert, setCancelledAlert] =
    useState<KitchenCancelledAlert | null>(initialCancelledAlert);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasInitialLoaded, setHasInitialLoaded] = useState(false);
  const [updatingTicketIds, setUpdatingTicketIds] = useState<string[]>([]);
  const [updatingItemKeys, setUpdatingItemKeys] = useState<string[]>([]);
  const [heldTakeawayTicketIds, setHeldTakeawayTicketIds] = useState<string[]>([]);
  const [parcelReadySinceByTicket, setParcelReadySinceByTicket] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<KitchenToastState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const guardKitchenAction = useCallback((targetStatus?: KitchenStatus): boolean => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return true;
    }
    const activeRole = useAuthStore.getState().user?.role ?? userRole;
    if (isCookRole(activeRole) && targetStatus === "SERVED") {
      setErrorMessage(KITCHEN_SERVE_FORBIDDEN_MESSAGE);
      return true;
    }
    if (!isReadOnlyKitchenRole(activeRole)) {
      return false;
    }
    setErrorMessage(KITCHEN_ACTION_FORBIDDEN_MESSAGE);
    return true;
  }, [userRole]);

  const ticketsRef = useRef<KitchenDisplayTicket[]>(tickets);
  useEffect(() => {
    ticketsRef.current = tickets;
  }, [tickets]);

  const cancelledAlertRef = useRef<KitchenCancelledAlert | null>(
    cancelledAlert,
  );
  useEffect(() => {
    cancelledAlertRef.current = cancelledAlert;
  }, [cancelledAlert]);

  const itemStagesRef = useRef(itemStagesByTicket);
  useEffect(() => {
    itemStagesRef.current = itemStagesByTicket;
  }, [itemStagesByTicket]);

  const inFlightRef = useRef<Set<string>>(new Set());
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const lastCompletedRef = useRef<{
    ticket: KitchenDisplayTicket;
    itemKey?: string;
    itemName?: string;
    previousItemStages?: Record<string, KitchenStatus>;
  } | null>(null);
  const knownInitialTickets = initialTickets ?? readCachedBoardTickets(tenantId, selectedStation);
  const soundEnabledRef = useRef(soundEnabled);
  const incomingOrderStationRef = useRef(selectedStation);
  const hasIncomingOrderBaselineRef = useRef(knownInitialTickets.length > 0);
  const seenIncomingOrderIdsRef = useRef(new Set(
    knownInitialTickets.filter(isLiveKitchenOrder).map((ticket) => ticket.id),
  ));
  const pendingIncomingOrderIdsRef = useRef(new Set<string>());
  const incomingAlertTimersRef = useRef(new Set<number>());
  soundEnabledRef.current = soundEnabled;

  const scheduleIncomingOrderAlerts = useCallback((count: number) => {
    if (!soundEnabledRef.current) return;
    for (let index = 0; index < count; index += 1) {
      const timerId = window.setTimeout(() => {
        incomingAlertTimersRef.current.delete(timerId);
        if (soundEnabledRef.current) playKitchenOrderAlert();
      }, index * 1250);
      incomingAlertTimersRef.current.add(timerId);
    }
  }, []);

  const notifyIncomingOrders = useCallback((
    incomingTickets: KitchenDisplayTicket[],
    station: KitchenStation,
    isSnapshot = true,
  ) => {
    const liveTickets = incomingTickets.filter(isLiveKitchenOrder);
    if (incomingOrderStationRef.current !== station) {
      incomingOrderStationRef.current = station;
      seenIncomingOrderIdsRef.current = new Set();
      hasIncomingOrderBaselineRef.current = false;
    }
    if (!hasIncomingOrderBaselineRef.current && isSnapshot) {
      seenIncomingOrderIdsRef.current = new Set(liveTickets.map((ticket) => ticket.id));
      hasIncomingOrderBaselineRef.current = true;
    }

    const newTickets = liveTickets.filter((ticket) =>
      pendingIncomingOrderIdsRef.current.has(ticket.id) ||
      (hasIncomingOrderBaselineRef.current && !seenIncomingOrderIdsRef.current.has(ticket.id)),
    );
    for (const ticket of liveTickets) {
      seenIncomingOrderIdsRef.current.add(ticket.id);
    }
    for (const ticket of incomingTickets) pendingIncomingOrderIdsRef.current.delete(ticket.id);
    if (seenIncomingOrderIdsRef.current.size > 1000) {
      const oldestId = seenIncomingOrderIdsRef.current.values().next().value;
      if (oldestId) seenIncomingOrderIdsRef.current.delete(oldestId);
    }
    scheduleIncomingOrderAlerts(newTickets.length);
  }, [scheduleIncomingOrderAlerts]);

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

  const showToast = useCallback((message: string, canUndo = false) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, message, canUndo });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((current) => (current?.id === id ? null : current));
      },
      canUndo ? 4500 : 2400,
    );
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const heldTakeawayIdsRef = useRef<string[]>(heldTakeawayTicketIds);
  useEffect(() => {
    heldTakeawayIdsRef.current = heldTakeawayTicketIds;
  }, [heldTakeawayTicketIds]);

  const takeawayHoldTimersRef = useRef<Map<string, number>>(new Map());

  const holdCompletedTakeawayTicket = useCallback((ticketId: string) => {
    const existingTimer = takeawayHoldTimersRef.current.get(ticketId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    setHeldTakeawayTicketIds((prev) =>
      prev.includes(ticketId) ? prev : [...prev, ticketId],
    );
    const timerId = window.setTimeout(() => {
      takeawayHoldTimersRef.current.delete(ticketId);
      setHeldTakeawayTicketIds((prev) => prev.filter((id) => id !== ticketId));
    }, TAKEAWAY_SERVED_HOLD_MS);
    takeawayHoldTimersRef.current.set(ticketId, timerId);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const timerId of takeawayHoldTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      takeawayHoldTimersRef.current.clear();
    };
  }, []);

  const mergeFetchedWithLockedCancelled = useCallback(
    (
      fetched: KitchenDisplayTicket[],
      previous: KitchenDisplayTicket[],
    ): KitchenDisplayTicket[] => {
      const heldSet = new Set(heldTakeawayIdsRef.current);
      const preserved = previous.filter(
        (ticket) =>
          (Boolean(ticket.cancelledMidPrep) || heldSet.has(ticket.id)) &&
          !fetched.some((remote) => remote.id === ticket.id),
      );
      if (preserved.length === 0) {
        return fetched;
      }
      return [...fetched, ...preserved];
    },
    [],
  );

  const syncTickets = useCallback(
    async (signal?: AbortSignal): Promise<boolean> => {
      if (!resolvedFetchOrders) return false;
      try {
        const fetchedFromServer = await resolvedFetchOrders(signal, selectedStation);
        if (signal?.aborted) return false;
        const fetched = restoreParcelReadySnapshots(
          fetchedFromServer,
          tenantId,
          selectedStation,
          Date.now(),
        );
        notifyIncomingOrders(fetched, selectedStation);
        for (const ticket of fetched) {
          if (!isParcelTicket(ticket)) continue;
          const readySince = getParcelReadySince(ticket.id);
          const isRecentServedParcel =
            ticket.kitchenStatus === "SERVED" &&
            readySince !== undefined &&
            Date.now() - readySince < PARCEL_READY_WINDOW_MS;
          if (
            ticket.kitchenStatus !== "READY" &&
            !isRecentServedParcel &&
            !heldTakeawayIdsRef.current.includes(ticket.id)
          ) {
            clearParcelReadySince(ticket.id);
          }
        }
        const merged = mergeFetchedWithLockedCancelled(
          fetched,
          ticketsRef.current,
        );
        ticketsRef.current = merged;
        setTickets(merged);
        setItemStagesByTicket((previousStages) => {
          const nextStages = { ...previousStages };
          for (const ticket of fetched) {
            if (!inFlightRef.current.has(ticket.id)) {
              delete nextStages[ticket.id];
            }
          }
          return nextStages;
        });
        setErrorMessage(null);
        setHasInitialLoaded(true);
        return true;
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          return false;
        }
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const cached = readCachedBoardTickets(tenantId, selectedStation);
          if (cached.length > 0 && ticketsRef.current.length === 0) {
            ticketsRef.current = cached;
            setTickets(cached);
          }
          setErrorMessage(null);
          setHasInitialLoaded(true);
          return false;
        }
        setErrorMessage(getErrorMessage(error));
        return false;
      }
    },
    [mergeFetchedWithLockedCancelled, notifyIncomingOrders, resolvedFetchOrders, selectedStation, tenantId],
  );

  useEffect(() => {
    if (!resolvedFetchOrders) {
      return;
    }

    if (
      initialTickets === undefined &&
      typeof navigator !== "undefined" &&
      !navigator.onLine
    ) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        const cached = readCachedBoardTickets(tenantId, selectedStation);
        if (cached.length > 0) {
          ticketsRef.current = cached;
          setTickets(cached);
        }
        setErrorMessage(null);
        setHasInitialLoaded(true);
      });
      return () => {
        active = false;
      };
    }

    const controller = new AbortController();
    resolvedFetchOrders(controller.signal, selectedStation)
      .then((fetched) => {
        if (controller.signal.aborted) return;
        notifyIncomingOrders(fetched, selectedStation);
        const merged = mergeFetchedWithLockedCancelled(
          fetched,
          ticketsRef.current,
        );
        ticketsRef.current = merged;
        setTickets(merged);
        setItemStagesByTicket((previousStages) => {
          const nextStages = { ...previousStages };
          for (const ticket of fetched) {
            if (!inFlightRef.current.has(ticket.id)) {
              delete nextStages[ticket.id];
            }
          }
          return nextStages;
        });
        setErrorMessage(null);
        setHasInitialLoaded(true);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const cached = readCachedBoardTickets(tenantId, selectedStation);
          if (cached.length > 0 && ticketsRef.current.length === 0) {
            ticketsRef.current = cached;
            setTickets(cached);
          }
          setErrorMessage(null);
          setHasInitialLoaded(true);
          return;
        }
        setErrorMessage(getErrorMessage(error));
        setHasInitialLoaded(true);
      });

    return () => {
      controller.abort();
    };
  }, [initialTickets, mergeFetchedWithLockedCancelled, notifyIncomingOrders, resolvedFetchOrders, selectedStation, tenantId]);

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, tickIntervalMs);

    return () => window.clearInterval(timerId);
  }, [tickIntervalMs]);

  // Keep live Kitchen board synced when Billing/PosLayout receives an order event over Centrifugo
  useEffect(() => {
    if (!shouldUseLiveApi || onFetchOrders) {
      return;
    }

    let prevLastOrder = useCentrifugoStore.getState().lastOrder;
    const unsubscribe = useCentrifugoStore.subscribe((state) => {
      const nextOrder = state.lastOrder;
      if (!nextOrder || nextOrder === prevLastOrder) {
        return;
      }
      prevLastOrder = nextOrder;
      if (nextOrder.orderId) {
        void syncTickets();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [shouldUseLiveApi, onFetchOrders, syncTickets]);

  useEffect(() => {
    if (!shouldUseLiveApi || onFetchOrders) {
      return;
    }
    const handleCatalogUpdated = () => {
      void syncTickets();
    };
    window.addEventListener("urqr:catalog-updated", handleCatalogUpdated);
    return () => {
      window.removeEventListener("urqr:catalog-updated", handleCatalogUpdated);
    };
  }, [shouldUseLiveApi, onFetchOrders, syncTickets]);

  // Fallback HTTP polling whenever Centrifugo WebSocket is disconnected
  useEffect(() => {
    if (!shouldUseLiveApi || centrifugoStatus !== "disconnected") {
      return;
    }

    const safeIntervalMs = Math.max(1000, pollingIntervalMs);
    const pollTimerId = window.setInterval(() => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }
      void syncTickets();
    }, safeIntervalMs);

    return () => {
      window.clearInterval(pollTimerId);
    };
  }, [centrifugoStatus, pollingIntervalMs, shouldUseLiveApi, syncTickets]);

  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tickets.reduce<KitchenDisplayTicket[]>((acc, ticket) => {
      // Keep locked mid-prep / after-prep cancelled tickets visible until acknowledged
      if (ticket.status === "CANCELLED" && !ticket.cancelledMidPrep) {
        return acc;
      }

      let stationTicket = ticket;
      if (selectedStation !== "ALL") {
        const hasStationTaggedItems = ticket.items.some(
          (item) =>
            typeof item.station === "string" && item.station.trim().length > 0,
        );
        if (hasStationTaggedItems) {
          const matchingItems = ticket.items.filter((item) => {
            const st = item.station?.trim().toUpperCase();
            return !st || st === "ALL" || st === selectedStation;
          });
          if (matchingItems.length === 0) {
            return acc;
          }
          stationTicket = {
            ...ticket,
            items: matchingItems,
          };
        }
      }

      if (!query) {
        acc.push(stationTicket);
        return acc;
      }

      const matchesTicket =
        stationTicket.orderNumber.toLowerCase().includes(query) ||
        Boolean(stationTicket.tableNumber?.toLowerCase().includes(query)) ||
        stationTicket.items.some(
          (item) =>
            item.name.toLowerCase().includes(query) ||
            item.station?.toLowerCase().includes(query) ||
            item.addons?.some((addon) => addon.toLowerCase().includes(query)),
        );

      if (matchesTicket) {
        acc.push(stationTicket);
      }
      return acc;
    }, []);
  }, [tickets, searchQuery, selectedStation]);

  const groupedTickets = useMemo<KitchenBoardGroups>(() => {
    const groups: KitchenBoardGroups = {
      QUEUED: [],
      PREPARING: [],
      READY: [],
      SERVED: [],
    };

    for (const ticket of filteredTickets) {
      if (ticket.cancelledMidPrep) {
        groups[ticket.kitchenStatus].push(ticket);
        continue;
      }

      if (ticket.kitchenStatus === "SERVED") {
        groups.SERVED.push(ticket);
        continue;
      }

      const stageOverrides = itemStagesByTicket[ticket.id];
      const byStage: Record<
        Exclude<KitchenStatus, "SERVED">,
        KitchenDisplayTicket["items"]
      > = {
        QUEUED: [],
        PREPARING: [],
        READY: [],
      };

      const isTakeaway = isParcelTicket(ticket);
      let anyActiveItem = false;
      let anyServedItem = false;
      const parcelPickupHoldItemIds: string[] = [];

      ticket.items.forEach((item, index) => {
        const uiKey = getItemUiKey(ticket.id, item, index);
        const itemStage =
          stageOverrides?.[uiKey] ?? item.kitchenStatus ?? ticket.kitchenStatus;
        if (itemStage === "SERVED") {
          anyServedItem = true;
          if (isTakeaway) {
            byStage.READY.push({ ...item, kitchenStatus: "READY", uiKey });
            parcelPickupHoldItemIds.push(uiKey);
          }
          return;
        }
        anyActiveItem = true;
        byStage[itemStage].push({ ...item, kitchenStatus: itemStage, uiKey });
      });

      if (!anyActiveItem && anyServedItem) {
        groups.SERVED.push(ticket);
        continue;
      }

      (["QUEUED", "PREPARING", "READY"] as const).forEach((stage) => {
        if (byStage[stage].length > 0) {
          groups[stage].push({
            ...ticket,
            kitchenStatus: stage,
            items: byStage[stage],
            ...(stage === "READY" && parcelPickupHoldItemIds.length > 0
              ? { parcelPickupHoldItemIds }
              : {}),
          });
        }
      });
    }

    const byCreatedAsc = (a: KitchenDisplayTicket, b: KitchenDisplayTicket) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt);

    const getUpdatedMs = (t: KitchenDisplayTicket) =>
      Date.parse(t.kitchenUpdatedAt ?? t.updatedAt ?? t.createdAt);

    groups.QUEUED.sort(byCreatedAsc);
    groups.PREPARING.sort(byCreatedAsc);
    groups.READY.sort(byCreatedAsc);
    groups.SERVED.sort((a, b) => getUpdatedMs(b) - getUpdatedMs(a));

    return groups;
  }, [filteredTickets, itemStagesByTicket]);

  const activeOrderCount = useMemo(() => {
    const activeIds = new Set<string>();
    for (const stage of ["QUEUED", "PREPARING", "READY"] as const) {
      for (const slice of groupedTickets[stage]) {
        activeIds.add(slice.id);
      }
    }
    return activeIds.size;
  }, [groupedTickets]);

  const transitionTicket = useCallback(
    async (ticketId: string, nextStatus?: KitchenStatus): Promise<boolean> => {
      if (guardKitchenAction()) {
        return false;
      }

      if (inFlightRef.current.has(ticketId)) {
        return false;
      }

      const previousTicket = ticketsRef.current.find((t) => t.id === ticketId);
      if (!previousTicket || previousTicket.cancelledMidPrep) {
        return false;
      }

      const targetStatus =
        nextStatus ?? NEXT_KITCHEN_STATUS[previousTicket.kitchenStatus];
      if (!targetStatus) {
        return false;
      }
      if (guardKitchenAction(targetStatus)) {
        return false;
      }

      const previousItemStages = itemStagesRef.current[ticketId];
      const optimisticUpdatedAt = new Date().toISOString();
      setErrorMessage(null);

      setTickets((prev) =>
        prev.map((ticket) =>
          ticket.id === ticketId
            ? {
                ...ticket,
                kitchenStatus: targetStatus,
                kitchenUpdatedAt: optimisticUpdatedAt,
              }
            : ticket,
        ),
      );
      setItemStagesByTicket((prev) => {
        if (!prev[ticketId]) return prev;
        const copy = { ...prev };
        delete copy[ticketId];
        return copy;
      });

      if (!resolvedUpdateStatus) {
        if (targetStatus === "SERVED") {
          lastCompletedRef.current = {
            ticket: previousTicket,
            previousItemStages,
          };
          showToast(
            `Order #${previousTicket.orderNumber} completed and cleared`,
            true,
          );
        } else {
          const label = targetStatus === "PREPARING" ? "Preparing" : "Served";
          showToast(`Order #${previousTicket.orderNumber} → ${label}`);
        }
        if (soundEnabled) playKitchenChime();
        return true;
      }

      inFlightRef.current.add(ticketId);
      setUpdatingTicketIds((prev) =>
        prev.includes(ticketId) ? prev : [...prev, ticketId],
      );

      try {
        const persisted = await resolvedUpdateStatus(ticketId, targetStatus);
        if (persisted) {
          rememberParcelReadyTicket(persisted, tenantId, selectedStation);
          setTickets((prev) =>
            prev.map((ticket) =>
              ticket.id === ticketId ? { ...ticket, ...persisted } : ticket,
            ),
          );
          if (
            persisted.kitchenStatus === "SERVED" &&
            persisted.orderType?.trim().toUpperCase() === "TAKEAWAY"
          ) {
            holdCompletedTakeawayTicket(ticketId);
          }
        }
        if (targetStatus === "SERVED") {
          lastCompletedRef.current = {
            ticket: previousTicket,
            previousItemStages,
          };
          showToast(
            `Order #${previousTicket.orderNumber} completed and cleared`,
            true,
          );
        } else {
          const label = targetStatus === "PREPARING" ? "Preparing" : "Served";
          showToast(`Order #${previousTicket.orderNumber} → ${label}`);
        }
        if (soundEnabled) playKitchenChime();
        return true;
      } catch (error) {
        // Roll back to pre-optimistic snapshot (especially on 409 Conflict)
        setTickets((prev) =>
          prev.map((ticket) =>
            ticket.id === ticketId ? previousTicket : ticket,
          ),
        );
        if (previousItemStages) {
          setItemStagesByTicket((prev) => ({
            ...prev,
            [ticketId]: previousItemStages,
          }));
        }
        setErrorMessage(getErrorMessage(error, previousTicket.orderNumber));
        return false;
      } finally {
        inFlightRef.current.delete(ticketId);
        setUpdatingTicketIds((prev) => prev.filter((id) => id !== ticketId));
      }
    },
    [guardKitchenAction, resolvedUpdateStatus, selectedStation, showToast, soundEnabled, tenantId],
  );

  const advanceItem = useCallback(
    async (ticketId: string, itemKey: string): Promise<boolean> => {
      if (guardKitchenAction()) {
        return false;
      }

      if (inFlightRef.current.has(ticketId)) {
        return false;
      }

      const ticket = ticketsRef.current.find((t) => t.id === ticketId);
      if (!ticket || ticket.cancelledMidPrep) {
        return false;
      }

      const currentStages = itemStagesRef.current[ticketId] ?? {};
      const allKeys = ticket.items.map((item, idx) =>
        getItemUiKey(ticket.id, item, idx),
      );
      const targetIndex = allKeys.indexOf(itemKey);
      if (targetIndex < 0) {
        return false;
      }

      const targetItem = ticket.items[targetIndex];
      if (!targetItem || (resolvedUpdateItemStatus && !targetItem.id)) {
        setErrorMessage(`Cannot update ${targetItem?.name ?? "item"}: the kitchen API did not provide an item ID.`);
        return false;
      }

      const currentStage =
        currentStages[itemKey] ?? targetItem.kitchenStatus ?? ticket.kitchenStatus;
      const nextStage = NEXT_KITCHEN_STATUS[currentStage];
      if (!nextStage) {
        return false;
      }
      if (guardKitchenAction(nextStage)) {
        return false;
      }

      const updatedStages: Record<string, KitchenStatus> = {};
      for (const k of allKeys) {
        const index = allKeys.indexOf(k);
        updatedStages[k] =
          currentStages[k] ??
          ticket.items[index]?.kitchenStatus ??
          ticket.kitchenStatus;
      }
      updatedStages[itemKey] = nextStage;
      setItemStagesByTicket((prev) => ({
        ...prev,
        [ticketId]: updatedStages,
      }));
      if (!resolvedUpdateItemStatus) {
        const isTakeawayReady =
          ticket.orderType?.trim().toUpperCase() === "TAKEAWAY" &&
          nextStage === "READY";
        const label =
          nextStage === "PREPARING"
            ? "Preparing"
            : isTakeawayReady
              ? "Completed"
              : nextStage === "READY"
                ? "Ready"
                : "Served";
        if (nextStage === "SERVED") {
          lastCompletedRef.current = {
            ticket,
            itemKey,
            itemName: targetItem.name,
            previousItemStages: currentStages,
          };
        }
        showToast(
          `${targetItem.name} (#${ticket.orderNumber}) → ${label}`,
          nextStage === "SERVED",
        );
        if (soundEnabled) playKitchenChime();
        return true;
      }
      const updatingKey = `${ticketId}::${itemKey}`;
      inFlightRef.current.add(ticketId);
      setUpdatingItemKeys((prev) =>
        prev.includes(updatingKey) ? prev : [...prev, updatingKey],
      );

      try {
        const persisted = await resolvedUpdateItemStatus(
          ticketId,
          targetItem.id!,
          nextStage,
        );
        if (persisted) {
          rememberParcelReadyTicket(persisted, tenantId, selectedStation);
          const nextTickets = ticketsRef.current.map((current) =>
            current.id === ticketId ? persisted : current,
          );
          ticketsRef.current = nextTickets;
          setTickets(nextTickets);
          setItemStagesByTicket((prev) => {
            const next = { ...prev };
            delete next[ticketId];
            return next;
          });
          if (
            persisted.kitchenStatus === "SERVED" &&
            persisted.orderType?.trim().toUpperCase() === "TAKEAWAY"
          ) {
            holdCompletedTakeawayTicket(ticketId);
          }
        }
        const isTakeawayReady =
          ticket.orderType?.trim().toUpperCase() === "TAKEAWAY" &&
          nextStage === "READY";
        const label =
          nextStage === "PREPARING"
            ? "Preparing"
            : isTakeawayReady
              ? "Completed"
              : nextStage === "READY"
                ? "Ready"
                : "Served";
        if (nextStage === "SERVED") {
          lastCompletedRef.current = {
            ticket,
            itemKey,
            itemName: targetItem.name,
            previousItemStages: currentStages,
          };
        }
        showToast(
          `${targetItem.name} (#${ticket.orderNumber}) → ${label}`,
          nextStage === "SERVED",
        );
        if (soundEnabled) playKitchenChime();
        return true;
      } catch (error) {
        const nextTickets = ticketsRef.current.map((current) =>
          current.id === ticketId ? ticket : current,
        );
        ticketsRef.current = nextTickets;
        setTickets(nextTickets);
        setItemStagesByTicket((prev) => {
          const next = { ...prev };
          if (Object.keys(currentStages).length > 0) {
            next[ticketId] = currentStages;
          } else {
            delete next[ticketId];
          }
          return next;
        });
        setErrorMessage(getErrorMessage(error, ticket.orderNumber));
        return false;
      } finally {
        inFlightRef.current.delete(ticketId);
        setUpdatingItemKeys((prev) => prev.filter((key) => key !== updatingKey));
      }
    },
    [guardKitchenAction, resolvedUpdateItemStatus, selectedStation, showToast, soundEnabled, tenantId],
  );

  const undoLastCompleted = useCallback(() => {
    if (guardKitchenAction()) {
      return;
    }

    const snapshot = lastCompletedRef.current;
    if (!snapshot) return;
    lastCompletedRef.current = null;

    if (snapshot.itemKey) {
      setItemStagesByTicket((prev) => {
        const existing = prev[snapshot.ticket.id] ?? {};
        return {
          ...prev,
          [snapshot.ticket.id]: {
            ...existing,
            ...(snapshot.previousItemStages ?? {}),
            [snapshot.itemKey!]: "READY",
          },
        };
      });
      showToast(
        `Restored ${snapshot.itemName ?? "item"} (#${snapshot.ticket.orderNumber})`,
      );
      return;
    }

    setTickets((prev) =>
      prev.map((ticket) =>
        ticket.id === snapshot.ticket.id ? snapshot.ticket : ticket,
      ),
    );
    if (snapshot.previousItemStages) {
      setItemStagesByTicket((prev) => ({
        ...prev,
        [snapshot.ticket.id]: snapshot.previousItemStages!,
      }));
    }
    showToast(`Restored Order #${snapshot.ticket.orderNumber}`);
  }, [guardKitchenAction, showToast]);

  const handleOrderCancelled = useCallback(
    (alert: KitchenCancelledAlert) => {
      if (recordBoardEventId(seenEventIdsRef.current, alert.eventId)) {
        return;
      }

      const existing = ticketsRef.current.find(
        (t) => t.id === alert.orderId || t.orderNumber === alert.orderNumber,
      );

      if (existing) {
        const stageOverrides = itemStagesRef.current[existing.id];
        const hasPreparedItem = stageOverrides
          ? Object.values(stageOverrides).some(
              (stage) => stage === "PREPARING" || stage === "READY",
            )
          : false;

        // Stage 1: QUEUED (with no active mid-prep items) -> remove silently + 2.4s toast
        if (existing.kitchenStatus === "QUEUED" && !hasPreparedItem) {
          const nextTickets = ticketsRef.current.filter(
            (t) => t.id !== existing.id,
          );
          ticketsRef.current = nextTickets;
          setTickets(nextTickets);
          if (
            cancelledAlertRef.current &&
            (cancelledAlertRef.current.orderId === existing.id ||
              cancelledAlertRef.current.orderNumber === existing.orderNumber)
          ) {
            cancelledAlertRef.current = null;
            setCancelledAlert(null);
          }
          showToast(
            `Order #${existing.orderNumber} cancelled before prep — removed from queue`,
          );
          return;
        }

        // Stage 2 & 3: PREPARING / READY -> lock in place with red alert until acknowledged
        if (
          existing.kitchenStatus === "PREPARING" ||
          existing.kitchenStatus === "READY" ||
          hasPreparedItem
        ) {
          const cancelStage =
            existing.kitchenStatus === "READY" ? "after_prep" : "mid_prep";
          const reasonText =
            alert.reason ??
            (cancelStage === "mid_prep"
              ? "Stop cooking immediately · Voided at POS"
              : "Order cancelled after prep · Recall from pass");

          const lockedTickets = ticketsRef.current.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  status: "CANCELLED" as const,
                  cancelledMidPrep: cancelStage as "mid_prep" | "after_prep",
                  cancelReason: reasonText,
                  cancelledAt: alert.cancelledAt,
                }
              : t,
          );
          ticketsRef.current = lockedTickets;
          setTickets(lockedTickets);
          const nextAlert: KitchenCancelledAlert = {
            ...alert,
            orderNumber: existing.orderNumber,
            reason: reasonText,
          };
          cancelledAlertRef.current = nextAlert;
          setCancelledAlert(nextAlert);
          return;
        }
      }

      // Do not spawn an orphaned mid-prep banner for orders not active on this board
    },
    [showToast],
  );

  const discardCancelledTicket = useCallback(
    (ticketId: string) => {
      if (guardKitchenAction()) {
        return;
      }

      const target = ticketsRef.current.find((t) => t.id === ticketId);
      const nextTickets = ticketsRef.current.filter((t) => t.id !== ticketId);
      ticketsRef.current = nextTickets;
      setTickets(nextTickets);
      setCancelledAlert((current) => {
        const shouldClear =
          current &&
          (current.orderId === ticketId ||
            (target && current.orderNumber === target.orderNumber));
        if (shouldClear) {
          cancelledAlertRef.current = null;
          return null;
        }
        return current;
      });
      if (target) {
        showToast(`Acknowledged & discarded Order #${target.orderNumber}`);
      }
    },
    [guardKitchenAction, showToast],
  );

  const applyRealtimeEvent = useCallback(
    (event: KitchenRealtimeTicketEvent) => {
      if (recordBoardEventId(seenEventIdsRef.current, event.eventId)) {
        return;
      }

      if (
        event.eventType === "kitchen.order_cancelled" ||
        (event.eventType === "order.status_changed" &&
          event.status?.toUpperCase() === "CANCELLED")
      ) {
        pendingIncomingOrderIdsRef.current.delete(event.orderId);
        handleOrderCancelled({
          orderId: event.orderId,
          orderNumber: event.orderNumber ?? event.orderId,
          reason: event.reason,
          cancelledAt: event.kitchenUpdatedAt ?? new Date().toISOString(),
        });
        return;
      }

      const isOrderCreated =
        event.eventType === "kitchen.order_created" ||
        event.eventType === "order.created";
      if (isOrderCreated) {
        pendingIncomingOrderIdsRef.current.add(event.orderId);
        if (event.ticket) {
          pendingIncomingOrderIdsRef.current.add(event.ticket.id);
          notifyIncomingOrders([event.ticket], selectedStation, false);
        }
      }

      // Order creation events can represent an additional KOT round for an
      // order that is already on this board. Fetch the snapshot even when the
      // order ID is known so the newly added ticket/items are not missed.
      if (
        (event.eventType === "kitchen.order_created" ||
          event.eventType === "order.created") &&
        !event.ticket
      ) {
        void syncTickets();
        return;
      }

      // Item status events carry an aggregate ticket status but omit the full
      // item list. Refresh the ticket so per-item states stay in sync across KDS clients.
      if (
        (event.eventType === "kitchen.status_changed" ||
          event.eventType === "order.kitchen_status_changed") &&
        !event.ticket
      ) {
        void syncTickets();
        return;
      }

      const knownTicket = ticketsRef.current.some(
        (t) => t.id === event.orderId,
      );
      if (!knownTicket) {
        if (event.ticket) {
          ticketsRef.current = [...ticketsRef.current, event.ticket];
          setTickets((prev) =>
            prev.some((t) => t.id === event.orderId)
              ? prev
              : [...prev, event.ticket!],
          );
          return;
        }

        // Real backend Centrifugo events omit line items on kitchen.order_created,
        // so fetch the full ticket snapshot synchronously outside React's state updater.
        void syncTickets();
        return;
      }

      setTickets((prev) => {
        const existingIndex = prev.findIndex((t) => t.id === event.orderId);
        if (existingIndex < 0) {
          return prev;
        }
        const current = prev[existingIndex];
        const nextStatus =
          event.kitchenStatus ??
          event.ticket?.kitchenStatus ??
          current.kitchenStatus;
        const updated: KitchenDisplayTicket = {
          ...current,
          ...(event.ticket ?? {}),
          kitchenStatus: nextStatus,
          kitchenUpdatedAt:
            event.kitchenUpdatedAt ??
            event.ticket?.kitchenUpdatedAt ??
            current.kitchenUpdatedAt,
        };
        const copy = [...prev];
        copy[existingIndex] = updated;
        ticketsRef.current = copy;
        return copy;
      });
    },
    [handleOrderCancelled, notifyIncomingOrders, selectedStation, syncTickets],
  );

  const replaceTickets = useCallback((nextTickets: KitchenDisplayTicket[]) => {
    ticketsRef.current = nextTickets;
    setTickets(nextTickets);
  }, []);

  const dismissCancelledAlert = useCallback(() => {
    if (guardKitchenAction()) {
      return;
    }

    const activeAlert = cancelledAlertRef.current;
    if (activeAlert) {
      const matchedTicket = ticketsRef.current.find(
        (t) =>
          t.id === activeAlert.orderId ||
          t.orderNumber === activeAlert.orderNumber,
      );
      if (matchedTicket) {
        discardCancelledTicket(matchedTicket.id);
        return;
      }
    }
    cancelledAlertRef.current = null;
    setCancelledAlert(null);
  }, [discardCancelledTicket, guardKitchenAction]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const toggleServedDrawer = useCallback(() => {
    setIsServedDrawerOpen((prev) => !prev);
  }, []);

  const clearSearch = useCallback(() => {
    setSearchQuery("");
  }, []);

  const baseReadyColumnTickets = useMemo(() => {
    const heldSet = new Set(heldTakeawayTicketIds);
    const heldTakeaway = groupedTickets.SERVED.filter(
      (ticket) => {
        if (!isParcelTicket(ticket)) return false;
        if (heldSet.has(ticket.id)) return true;
        const readySince = getParcelReadySince(ticket.id) ?? ticket.parcelReadySince
          ?? getParcelServerReadySince(ticket);
        return readySince !== undefined && nowMs - readySince < PARCEL_READY_WINDOW_MS;
      },
    );
    if (heldTakeaway.length === 0) {
      return groupedTickets.READY;
    }
    return [...groupedTickets.READY, ...heldTakeaway];
  }, [groupedTickets.READY, groupedTickets.SERVED, heldTakeawayTicketIds, nowMs]);

  useEffect(() => {
    const parcelTicketIds = baseReadyColumnTickets
      .filter(isParcelTicket)
      .map((ticket) => ticket.id);
    const next: Record<string, number> = {};
    for (const ticketId of parcelTicketIds) {
      const ticket = baseReadyColumnTickets.find((candidate) => candidate.id === ticketId);
      const readySince = parcelReadySinceByTicket[ticketId] ?? getParcelReadySince(ticketId)
        ?? ticket?.parcelReadySince
        ?? (ticket ? getParcelServerReadySince(ticket) : undefined)
        ?? Date.now();
      next[ticketId] = readySince;
      storeParcelReadySince(ticketId, readySince);
      if (ticket) storeParcelReadySnapshot(tenantId, selectedStation, ticket, readySince);
    }
    const currentIds = Object.keys(parcelReadySinceByTicket);
    const nextIds = Object.keys(next);
    const unchanged =
      currentIds.length === nextIds.length &&
      nextIds.every((ticketId) => parcelReadySinceByTicket[ticketId] === next[ticketId]);
    if (!unchanged) {
      queueMicrotask(() => setParcelReadySinceByTicket(next));
    }
  }, [baseReadyColumnTickets, parcelReadySinceByTicket, selectedStation, tenantId]);

  const readyColumnTickets = useMemo(
    () => baseReadyColumnTickets.flatMap((ticket) => {
      if (!isParcelTicket(ticket)) return [ticket];
      if (ticket.kitchenStatus !== "READY" && ticket.kitchenStatus !== "SERVED") return [];
      const readySince = parcelReadySinceByTicket[ticket.id] ?? getParcelReadySince(ticket.id)
        ?? ticket.parcelReadySince
        ?? getParcelServerReadySince(ticket)
        ?? nowMs;
      if (nowMs - readySince >= PARCEL_READY_WINDOW_MS) return [];
      if (ticket.kitchenStatus === "SERVED") {
        const servedItems = ticket.items
          .filter((item) => item.kitchenStatus === "SERVED")
          .map((item) => ({ ...item, kitchenStatus: "READY" as const }));
        const pickupHoldItemIds = servedItems.flatMap((item) => {
          const id = item.uiKey ?? item.id;
          return id ? [id] : [];
        });
        return [{
          ...ticket,
          kitchenStatus: "READY" as const,
          items: servedItems,
          parcelReadySince: readySince,
          parcelPickupHoldItemIds: pickupHoldItemIds,
        }];
      }
      return [{ ...ticket, parcelReadySince: readySince }];
    }),
    [baseReadyColumnTickets, nowMs, parcelReadySinceByTicket],
  );

  const activeCount = activeOrderCount;

  return {
    tickets: filteredTickets,
    groupedTickets,
    readyColumnTickets,
    activeCount,
    totalOrdersCount: activeCount + groupedTickets.SERVED.length,
    isLoading: Boolean(onFetchOrders || shouldUseLiveApi) && !hasInitialLoaded,
    nowMs,
    selectedStation,
    setSelectedStation,
    isStationLocked,
    searchQuery,
    setSearchQuery,
    clearSearch,
    isServedDrawerOpen,
    setIsServedDrawerOpen,
    toggleServedDrawer,
    cancelledAlert,
    setCancelledAlert,
    dismissCancelledAlert,
    discardCancelledTicket,
    handleOrderCancelled,
    applyRealtimeEvent,
    replaceTickets,
    syncTickets,
    transitionTicket,
    advanceItem,
    updatingItemKeys,
    undoLastCompleted,
    updatingTicketIds,
    errorMessage,
    setErrorMessage,
    clearError,
    toast,
    dismissToast,
  };
}

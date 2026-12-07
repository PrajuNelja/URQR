import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  NEXT_KITCHEN_STATUS,
  type KitchenCancelledAlert,
  type KitchenDisplayTicket,
  type KitchenRealtimeTicketEvent,
  type KitchenStatus,
} from "./kitchenTypes";

const MAX_SEEN_EVENT_IDS = 500;

export interface UseKitchenBoardOptions {
  initialTickets?: KitchenDisplayTicket[];
  initialCancelledAlert?: KitchenCancelledAlert | null;
  tickIntervalMs?: number;
  onUpdateStatus?: (
    ticketId: string,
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

function getErrorMessage(error: unknown, orderNumber: string): string {
  if (isConflictError(error)) {
    return `Order #${orderNumber} was updated elsewhere (409 Conflict). Ticket reverted.`;
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return `Unable to update Order #${orderNumber}. Please try again.`;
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

/**
 * Hardened board state hook for Kitchen Display System:
 * - Optimistic kitchen status transitions with 409 Conflict rollback
 * - Bounded `eventId` duplicate suppression for realtime events
 * - Mid-prep cancellation alert state & dismissal
 */
export function useKitchenBoard({
  initialTickets = [],
  initialCancelledAlert = null,
  tickIntervalMs = 1000,
  onUpdateStatus,
}: UseKitchenBoardOptions = {}) {
  const [tickets, setTickets] =
    useState<KitchenDisplayTicket[]>(initialTickets);
  const [searchQuery, setSearchQuery] = useState("");
  const [isServedDrawerOpen, setIsServedDrawerOpen] = useState(false);
  const [cancelledAlert, setCancelledAlert] =
    useState<KitchenCancelledAlert | null>(initialCancelledAlert);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [updatingTicketIds, setUpdatingTicketIds] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const ticketsRef = useRef<KitchenDisplayTicket[]>(tickets);
  useEffect(() => {
    ticketsRef.current = tickets;
  }, [tickets]);

  const inFlightRef = useRef<Set<string>>(new Set());
  const seenEventIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, tickIntervalMs);

    return () => window.clearInterval(timerId);
  }, [tickIntervalMs]);

  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tickets.filter((ticket) => {
      if (ticket.status === "CANCELLED") return false;
      if (!query) return true;
      if (ticket.orderNumber.toLowerCase().includes(query)) return true;
      if (ticket.tableNumber?.toLowerCase().includes(query)) return true;
      return ticket.items.some(
        (item) =>
          item.name.toLowerCase().includes(query) ||
          item.addons?.some((addon) => addon.toLowerCase().includes(query)),
      );
    });
  }, [tickets, searchQuery]);

  const groupedTickets = useMemo<KitchenBoardGroups>(() => {
    const groups: KitchenBoardGroups = {
      QUEUED: [],
      PREPARING: [],
      READY: [],
      SERVED: [],
    };

    for (const ticket of filteredTickets) {
      groups[ticket.kitchenStatus].push(ticket);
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
  }, [filteredTickets]);

  const transitionTicket = useCallback(
    async (ticketId: string, nextStatus?: KitchenStatus): Promise<boolean> => {
      if (inFlightRef.current.has(ticketId)) {
        return false;
      }

      const previousTicket = ticketsRef.current.find((t) => t.id === ticketId);
      if (!previousTicket) {
        return false;
      }

      const targetStatus =
        nextStatus ?? NEXT_KITCHEN_STATUS[previousTicket.kitchenStatus];
      if (!targetStatus) {
        return false;
      }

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

      if (!onUpdateStatus) {
        return true;
      }

      inFlightRef.current.add(ticketId);
      setUpdatingTicketIds((prev) =>
        prev.includes(ticketId) ? prev : [...prev, ticketId],
      );

      try {
        const persisted = await onUpdateStatus(ticketId, targetStatus);
        if (persisted) {
          setTickets((prev) =>
            prev.map((ticket) =>
              ticket.id === ticketId ? { ...ticket, ...persisted } : ticket,
            ),
          );
        }
        return true;
      } catch (error) {
        // Roll back to pre-optimistic snapshot (especially on 409 Conflict)
        setTickets((prev) =>
          prev.map((ticket) =>
            ticket.id === ticketId ? previousTicket : ticket,
          ),
        );
        setErrorMessage(getErrorMessage(error, previousTicket.orderNumber));
        return false;
      } finally {
        inFlightRef.current.delete(ticketId);
        setUpdatingTicketIds((prev) => prev.filter((id) => id !== ticketId));
      }
    },
    [onUpdateStatus],
  );

  const handleOrderCancelled = useCallback(
    (alert: KitchenCancelledAlert) => {
      if (recordBoardEventId(seenEventIdsRef.current, alert.eventId)) {
        return;
      }

      const existing = ticketsRef.current.find(
        (t) =>
          t.id === alert.orderId ||
          t.orderNumber === alert.orderNumber,
      );

      if (existing) {
        setTickets((prev) => prev.filter((t) => t.id !== existing.id));
      }

      // Surface mid-prep cancel alert whenever ticket was active or orderNumber matches
      if (!existing || existing.kitchenStatus !== "SERVED") {
        setCancelledAlert({
          ...alert,
          orderNumber: existing?.orderNumber ?? alert.orderNumber,
        });
      }
    },
    [],
  );

  const applyRealtimeEvent = useCallback(
    (event: KitchenRealtimeTicketEvent) => {
      if (recordBoardEventId(seenEventIdsRef.current, event.eventId)) {
        return;
      }

      if (
        event.eventType === "order.status_changed" &&
        event.status?.toUpperCase() === "CANCELLED"
      ) {
        handleOrderCancelled({
          orderId: event.orderId,
          orderNumber: event.orderNumber ?? event.orderId,
          reason: event.reason,
          cancelledAt: event.kitchenUpdatedAt ?? new Date().toISOString(),
        });
        return;
      }

      setTickets((prev) => {
        const existingIndex = prev.findIndex((t) => t.id === event.orderId);
        if (existingIndex >= 0) {
          const current = prev[existingIndex];
          const nextStatus =
            event.kitchenStatus ?? event.ticket?.kitchenStatus ?? current.kitchenStatus;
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
          return copy;
        }

        if (event.ticket) {
          return [...prev, event.ticket];
        }

        return prev;
      });
    },
    [handleOrderCancelled],
  );

  const replaceTickets = useCallback((nextTickets: KitchenDisplayTicket[]) => {
    setTickets(nextTickets);
  }, []);

  const dismissCancelledAlert = useCallback(() => {
    setCancelledAlert(null);
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const toggleServedDrawer = useCallback(() => {
    setIsServedDrawerOpen((prev) => !prev);
  }, []);

  const activeCount =
    groupedTickets.QUEUED.length +
    groupedTickets.PREPARING.length +
    groupedTickets.READY.length;

  return {
    tickets: filteredTickets,
    groupedTickets,
    activeCount,
    nowMs,
    searchQuery,
    setSearchQuery,
    isServedDrawerOpen,
    setIsServedDrawerOpen,
    toggleServedDrawer,
    cancelledAlert,
    setCancelledAlert,
    dismissCancelledAlert,
    handleOrderCancelled,
    applyRealtimeEvent,
    replaceTickets,
    transitionTicket,
    updatingTicketIds,
    errorMessage,
    setErrorMessage,
    clearError,
  };
}

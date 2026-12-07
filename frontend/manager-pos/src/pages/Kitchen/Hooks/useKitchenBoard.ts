import { useCallback, useEffect, useMemo, useState } from "react";

import {
  NEXT_KITCHEN_STATUS,
  type KitchenCancelledAlert,
  type KitchenOrderTicket,
  type KitchenStatus,
} from "./kitchenTypes";

export interface UseKitchenBoardOptions {
  initialTickets?: KitchenOrderTicket[];
  initialCancelledAlert?: KitchenCancelledAlert | null;
  tickIntervalMs?: number;
}

export interface KitchenBoardGroups {
  QUEUED: KitchenOrderTicket[];
  PREPARING: KitchenOrderTicket[];
  READY: KitchenOrderTicket[];
  SERVED: KitchenOrderTicket[];
}

/**
 * Board state hook for Kitchen Display System (Phase 2 Day 1 scaffold).
 * Ready to bind Wave 1 `kitchenApi.ts` queries/mutations and Centrifugo events.
 */
export function useKitchenBoard({
  initialTickets = [],
  initialCancelledAlert = null,
  tickIntervalMs = 1000,
}: UseKitchenBoardOptions = {}) {
  const [tickets, setTickets] = useState<KitchenOrderTicket[]>(initialTickets);
  const [searchQuery, setSearchQuery] = useState("");
  const [isServedDrawerOpen, setIsServedDrawerOpen] = useState(false);
  const [cancelledAlert, setCancelledAlert] =
    useState<KitchenCancelledAlert | null>(initialCancelledAlert);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, tickIntervalMs);

    return () => window.clearInterval(timerId);
  }, [tickIntervalMs]);

  const filteredTickets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return tickets;

    return tickets.filter((ticket) => {
      if (ticket.orderNumber.toLowerCase().includes(query)) return true;
      if (ticket.tableLabel?.toLowerCase().includes(query)) return true;
      return ticket.items.some((item) =>
        item.name.toLowerCase().includes(query),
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

    const byCreatedAsc = (a: KitchenOrderTicket, b: KitchenOrderTicket) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt);

    groups.QUEUED.sort(byCreatedAsc);
    groups.PREPARING.sort(byCreatedAsc);
    groups.READY.sort(byCreatedAsc);
    groups.SERVED.sort(
      (a, b) => Date.parse(b.kitchenUpdatedAt) - Date.parse(a.kitchenUpdatedAt),
    );

    return groups;
  }, [filteredTickets]);

  const transitionTicket = useCallback(
    (ticketId: string, nextStatus?: KitchenStatus) => {
      const updatedAt = new Date().toISOString();
      setTickets((prev) =>
        prev.map((ticket) => {
          if (ticket.id !== ticketId) return ticket;
          const targetStatus =
            nextStatus ?? NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
          if (!targetStatus) return ticket;
          return {
            ...ticket,
            kitchenStatus: targetStatus,
            kitchenUpdatedAt: updatedAt,
          };
        }),
      );
    },
    [],
  );

  const dismissCancelledAlert = useCallback(() => {
    setCancelledAlert(null);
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
    transitionTicket,
  };
}

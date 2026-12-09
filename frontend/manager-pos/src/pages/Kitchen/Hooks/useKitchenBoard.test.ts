// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../../lib/authStore";
import { useCentrifugoStore } from "../../../lib/centrifugo/centrifugoStore";
import * as ordersApi from "../../Table_Management/Components/Dashboard/ordersApi";
import * as kitchenApi from "../kitchenApi";
import type { KitchenDisplayTicket } from "./kitchenTypes";
import { useKitchenBoard } from "./useKitchenBoard";

function makeTicket(
  overrides: Partial<KitchenDisplayTicket> = {},
): KitchenDisplayTicket {
  return {
    id: "ord-1",
    orderNumber: "ORD-2001",
    tableNumber: "Table 4",
    kitchenStatus: "QUEUED",
    createdAt: "2026-12-07T10:00:00.000Z",
    kitchenUpdatedAt: "2026-12-07T10:00:00.000Z",
    items: [
      {
        id: "item-1",
        name: "Wagyu Ribeye",
        quantity: 2,
        addons: ["Extra Herb Butter", "Medium Rare"],
      },
    ],
    ...overrides,
  };
}

describe("useKitchenBoard", () => {
  it("optimistically advances a ticket and confirms persisted status", async () => {
    const onUpdateStatus = vi.fn(async (id, nextStatus) =>
      makeTicket({ id, kitchenStatus: nextStatus }),
    );

    const { result } = renderHook(() =>
      useKitchenBoard({
        initialTickets: [makeTicket()],
        onUpdateStatus,
      }),
    );

    let ok = false;
    await act(async () => {
      ok = await result.current.transitionTicket("ord-1");
    });

    expect(ok).toBe(true);
    expect(onUpdateStatus).toHaveBeenCalledWith("ord-1", "PREPARING");
    expect(result.current.groupedTickets.QUEUED).toHaveLength(0);
    expect(result.current.groupedTickets.PREPARING).toHaveLength(1);
    expect(result.current.errorMessage).toBeNull();
  });

  it("rolls back optimistic transition and sets error on 409 CONFLICT", async () => {
    const conflictError = Object.assign(new Error("Conflict"), {
      response: { status: 409 },
    });
    const onUpdateStatus = vi.fn().mockRejectedValue(conflictError);

    const { result } = renderHook(() =>
      useKitchenBoard({
        initialTickets: [makeTicket({ kitchenStatus: "QUEUED" })],
        onUpdateStatus,
      }),
    );

    let ok = true;
    await act(async () => {
      ok = await result.current.transitionTicket("ord-1", "PREPARING");
    });

    expect(ok).toBe(false);
    expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    expect(result.current.groupedTickets.PREPARING).toHaveLength(0);
    expect(result.current.errorMessage).toContain("409 Conflict");
  });

  it("applies stage-based cancel rules: removes QUEUED silently, locks PREPARING until discarded, and suppresses duplicate eventId", () => {
    const queuedTicket = makeTicket({ id: "ord-q", orderNumber: "ORD-2006" });
    const preparingTicket = makeTicket({
      id: "ord-7",
      orderNumber: "ORD-2007",
      kitchenStatus: "PREPARING",
    });
    const newTicket = makeTicket({
      id: "ord-8",
      orderNumber: "ORD-2008",
      kitchenStatus: "QUEUED",
    });

    const { result } = renderHook(() =>
      useKitchenBoard({ initialTickets: [queuedTicket, preparingTicket] }),
    );

    // Realtime deduplication
    act(() => {
      result.current.applyRealtimeEvent({
        eventId: "evt-new-8",
        eventType: "order.paid",
        orderId: "ord-8",
        ticket: newTicket,
      });
      result.current.applyRealtimeEvent({
        eventId: "evt-new-8",
        eventType: "order.paid",
        orderId: "ord-8",
        ticket: newTicket,
      });
    });

    expect(result.current.groupedTickets.QUEUED).toHaveLength(2);

    // 1. Cancel QUEUED -> removed silently + info toast
    act(() => {
      result.current.handleOrderCancelled({
        eventId: "evt-cancel-q",
        orderId: "ord-q",
        orderNumber: "ORD-2006",
        cancelledAt: "2026-12-07T10:04:00.000Z",
      });
    });
    expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    expect(result.current.toast?.message).toContain("ORD-2006");

    // 2. Cancel PREPARING -> NEVER auto-removed; locked in PREPARING with mid_prep flag
    act(() => {
      result.current.handleOrderCancelled({
        eventId: "evt-cancel-7",
        orderId: "ord-7",
        orderNumber: "ORD-2007",
        reason: "Guest changed mind",
        cancelledAt: "2026-12-07T10:05:00.000Z",
      });
    });

    expect(result.current.groupedTickets.PREPARING).toHaveLength(1);
    expect(result.current.groupedTickets.PREPARING[0].cancelledMidPrep).toBe(
      "mid_prep",
    );
    expect(result.current.cancelledAlert?.orderNumber).toBe("ORD-2007");

    // 3. Acknowledge & Discard removes locked ticket and clears alert
    act(() => {
      result.current.discardCancelledTicket("ord-7");
    });
    expect(result.current.groupedTickets.PREPARING).toHaveLength(0);
    expect(result.current.cancelledAlert).toBeNull();
  });

  it("excludes non-mid-prep CANCELLED tickets from active columns and supports Undo on Completed", async () => {
    const { result } = renderHook(() =>
      useKitchenBoard({
        initialTickets: [
          makeTicket({ id: "ord-ready", orderNumber: "ORD-2099", kitchenStatus: "READY" }),
          makeTicket({ id: "ord-cancelled", status: "CANCELLED" }),
        ],
      }),
    );

    expect(result.current.groupedTickets.QUEUED).toHaveLength(0);
    expect(result.current.groupedTickets.READY).toHaveLength(1);

    await act(async () => {
      await result.current.transitionTicket("ord-ready");
    });

    expect(result.current.groupedTickets.READY).toHaveLength(0);
    expect(result.current.groupedTickets.SERVED).toHaveLength(1);
    expect(result.current.toast?.canUndo).toBe(true);

    act(() => {
      result.current.undoLastCompleted();
    });

    expect(result.current.groupedTickets.READY).toHaveLength(1);
    expect(result.current.groupedTickets.SERVED).toHaveLength(0);
  });
});

describe("useKitchenBoard orders fallback when /kitchen/orders is unmounted", () => {
  afterEach(() => {
    useAuthStore.getState().clearAuth();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("falls back to GET /api/v1/orders when /kitchen/orders returns 500 and transitions tickets locally", async () => {
    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA-FALLBACK",
      user: { id: "u-cook", name: "Cook", role: "COOK" },
    });

    vi.spyOn(kitchenApi, "fetchKitchenOrders").mockRejectedValue(
      new kitchenApi.KitchenApiError({
        code: "API_ERROR",
        status: 500,
        message: "Kitchen API request failed (500).",
      }),
    );

    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({
      number: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      first: true,
      last: true,
      empty: false,
      content: [
        {
          id: "ord-bill-1",
          orderNumber: "ORD-9001",
          status: "COMPLETED",
          paymentStatus: "PAID",
          subtotal: 250,
          discountTotal: 0,
          taxTotal: 12.5,
          grandTotal: 262.5,
          createdAt: "2026-12-07T10:30:00.000Z",
          updatedAt: "2026-12-07T10:30:00.000Z",
          items: [
            {
              id: "line-1",
              menuItemId: "item-1",
              name: "Filter Coffee",
              price: 125,
              quantity: 2,
              discount: 0,
              cgst: 6.25,
              sgst: 6.25,
              vat: 0,
              lineTotal: 262.5,
            },
          ],
        },
      ],
    });

    const { result } = renderHook(() => useKitchenBoard());

    await waitFor(() => {
      expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    });

    expect(result.current.errorMessage).toBeNull();
    expect(result.current.groupedTickets.QUEUED[0].orderNumber).toBe("ORD-9001");

    await act(async () => {
      await result.current.transitionTicket("ord-bill-1", "PREPARING");
    });

    expect(result.current.groupedTickets.QUEUED).toHaveLength(0);
    expect(result.current.groupedTickets.PREPARING).toHaveLength(1);
    expect(result.current.errorMessage).toBeNull();
  });

  it("blocks kitchen mutations for MANAGER login and shows permission banner instead", async () => {
    useAuthStore.setState({
      accessToken: "mgr-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "pos_manager_1", name: "pos_manager_1", role: "MANAGER" },
    });

    const onUpdateStatus = vi.fn();
    const { result } = renderHook(() =>
      useKitchenBoard({
        initialTickets: [
          makeTicket({ id: "ord-q", orderNumber: "ORD-Q", kitchenStatus: "QUEUED" }),
          makeTicket({
            id: "ord-c",
            orderNumber: "ORD-C",
            kitchenStatus: "PREPARING",
            status: "CANCELLED",
            cancelledMidPrep: "mid_prep",
          }),
        ],
        initialCancelledAlert: {
          orderId: "ord-c",
          orderNumber: "ORD-C",
          reason: "Guest Left",
          cancelledAt: "2026-12-08T10:00:00.000Z",
        },
        onUpdateStatus,
      }),
    );

    let moved = true;
    await act(async () => {
      moved = await result.current.transitionTicket("ord-q", "PREPARING");
    });
    expect(moved).toBe(false);
    expect(onUpdateStatus).not.toHaveBeenCalled();
    expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    expect(result.current.errorMessage).toContain("You are not allowed to perform this action");

    act(() => {
      result.current.clearError();
      result.current.discardCancelledTicket("ord-c");
    });
    expect(result.current.groupedTickets.PREPARING).toHaveLength(1);
    expect(result.current.errorMessage).toContain("You are not allowed to perform this action");

    act(() => {
      result.current.clearError();
      result.current.dismissCancelledAlert();
    });
    expect(result.current.cancelledAlert).not.toBeNull();
    expect(result.current.errorMessage).toContain("You are not allowed to perform this action");
  });

  it("polls kitchen tickets via HTTP when Centrifugo is disconnected and stops polling once connected", async () => {
    vi.useFakeTimers();
    try {
      useCentrifugoStore.getState().setStatus("disconnected");
      const onFetchOrders = vi.fn().mockResolvedValue([makeTicket()]);

      renderHook(() =>
        useKitchenBoard({
          enableApi: true,
          pollingIntervalMs: 5000,
          onFetchOrders,
        }),
      );

      // Flush initial mount fetch
      await act(async () => {
        await Promise.resolve();
      });
      expect(onFetchOrders).toHaveBeenCalledTimes(1);

      // Advance 5s while disconnected -> triggers fallback HTTP poll
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(onFetchOrders).toHaveBeenCalledTimes(2);

      // Switch to connected -> polling stops
      act(() => {
        useCentrifugoStore.getState().setStatus("connected");
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(onFetchOrders).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      useCentrifugoStore.getState().setStatus("disconnected");
    }
  });
});

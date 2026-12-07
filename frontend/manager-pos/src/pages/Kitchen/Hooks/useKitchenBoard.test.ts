// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { KitchenDisplayTicket } from "./kitchenTypes";
import { useKitchenBoard } from "./useKitchenBoard";

function makeTicket(
  overrides: Partial<KitchenDisplayTicket> = {},
): KitchenDisplayTicket {
  return {
    id: "ord-1",
    orderNumber: "ORD-2001",
    tableNumber: "T-04",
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

  it("suppresses duplicate eventId updates and handles mid-prep cancellation & dismissal", () => {
    const initial = makeTicket({ id: "ord-7", orderNumber: "ORD-2007" });
    const newTicket = makeTicket({
      id: "ord-8",
      orderNumber: "ORD-2008",
      kitchenStatus: "QUEUED",
    });

    const { result } = renderHook(() =>
      useKitchenBoard({ initialTickets: [initial] }),
    );

    act(() => {
      result.current.applyRealtimeEvent({
        eventId: "evt-new-8",
        eventType: "order.paid",
        orderId: "ord-8",
        ticket: newTicket,
      });
      // Duplicate eventId -> suppressed
      result.current.applyRealtimeEvent({
        eventId: "evt-new-8",
        eventType: "order.paid",
        orderId: "ord-8",
        ticket: newTicket,
      });
      // Status transition on ord-7
      result.current.applyRealtimeEvent({
        eventId: "evt-prep-7",
        eventType: "order.kitchen_status_changed",
        orderId: "ord-7",
        kitchenStatus: "PREPARING",
      });
    });

    expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    expect(result.current.groupedTickets.PREPARING).toHaveLength(1);

    // Cancel ord-7 mid-prep
    act(() => {
      result.current.handleOrderCancelled({
        eventId: "evt-cancel-7",
        orderId: "ord-7",
        orderNumber: "ORD-2007",
        reason: "Guest changed mind",
        cancelledAt: "2026-12-07T10:05:00.000Z",
      });
    });

    expect(result.current.groupedTickets.PREPARING).toHaveLength(0);
    expect(result.current.cancelledAlert?.orderNumber).toBe("ORD-2007");
    expect(result.current.cancelledAlert?.reason).toBe("Guest changed mind");

    // Dismiss then replay same cancel eventId -> suppressed
    act(() => {
      result.current.dismissCancelledAlert();
      result.current.handleOrderCancelled({
        eventId: "evt-cancel-7",
        orderId: "ord-7",
        orderNumber: "ORD-2007",
        reason: "Guest changed mind",
        cancelledAt: "2026-12-07T10:05:00.000Z",
      });
    });

    expect(result.current.cancelledAlert).toBeNull();
  });

  it("excludes tickets with status CANCELLED from active KDS columns", () => {
    const { result } = renderHook(() =>
      useKitchenBoard({
        initialTickets: [
          makeTicket({ id: "ord-active", status: "COMPLETED" }),
          makeTicket({ id: "ord-cancelled", status: "CANCELLED" }),
        ],
      }),
    );

    expect(result.current.groupedTickets.QUEUED).toHaveLength(1);
    expect(result.current.groupedTickets.QUEUED[0].id).toBe("ord-active");
  });
});

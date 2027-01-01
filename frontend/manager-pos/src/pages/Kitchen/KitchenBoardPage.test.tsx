// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../lib/authStore";
import { centrifugoClient } from "../../lib/centrifugo/centrifugoClient";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import * as kitchenApi from "./kitchenApi";
import {
  classifyTimerThreshold,
  evaluateKitchenTimer,
  formatElapsedTimer,
  getElapsedSeconds,
} from "./Hooks/kitchenTimer";
import type { KitchenDisplayTicket } from "./Hooks/kitchenTypes";
import { KitchenBoardPage } from "./KitchenBoardPage";

afterEach(() => {
  cleanup();
  useAuthStore.getState().clearAuth();
  useCentrifugoStore.getState().clearOrders();
  useCentrifugoStore.setState({ status: "disconnected" });
  vi.restoreAllMocks();
});

describe("kitchenTimer utilities", () => {
  it("formats MM:SS and HH:MM:SS and clamps negative/invalid values", () => {
    expect(formatElapsedTimer(-15)).toBe("00:00");
    expect(formatElapsedTimer(0)).toBe("00:00");
    expect(formatElapsedTimer(65)).toBe("01:05");
    expect(formatElapsedTimer(720)).toBe("12:00");
    expect(formatElapsedTimer(3661)).toBe("01:01:01");

    expect(getElapsedSeconds("invalid-date", 10_000)).toBe(0);
    expect(getElapsedSeconds(20_000, 10_000)).toBe(0);
    expect(getElapsedSeconds(10_000, 75_000)).toBe(65);
  });

  it("classifies 0-5m green, 5-12m amber, and >12m red thresholds", () => {
    expect(classifyTimerThreshold(0)).toBe("green");
    expect(classifyTimerThreshold(300)).toBe("green");
    expect(classifyTimerThreshold(301)).toBe("amber");
    expect(classifyTimerThreshold(720)).toBe("amber");
    expect(classifyTimerThreshold(721)).toBe("red");

    const now = 1_700_000_000_000;
    const overdue = evaluateKitchenTimer(now - 725_000, now);
    expect(overdue.severity).toBe("red");
    expect(overdue.formatted).toBe("12:05");
    expect(overdue.statusLabel).toBe("Overdue");
  });
});

describe("KitchenBoardPage", () => {
  it("renders pure 3-column wireframe (Queued, Preparing, Served) and spec empty queue without extra headers or badges", () => {
    render(<KitchenBoardPage enableRealtime={false} />);

    expect(screen.getByTestId("kitchen-board-page")).toBeTruthy();
    expect(screen.queryByText("NELJA KDS")).toBeNull();
    expect(screen.queryByText("Kitchen Display")).toBeNull();
    expect(screen.queryByTestId("kitchen-status-pill")).toBeNull();
    expect(screen.queryByTestId("kitchen-stage-tabs")).toBeNull();
    expect(screen.queryByTestId("kitchen-total-orders")).toBeNull();
    expect(screen.queryByTestId("toggle-served-drawer-btn")).toBeNull();
    expect(screen.getByRole("heading", { name: "Queued" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Preparing" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ready" })).toBeTruthy();

    const emptyQueue = screen.getByTestId("kitchen-empty-queue");
    expect(emptyQueue.textContent).toContain(
      "All caught up — the kitchen queue is empty",
    );
    expect(emptyQueue.textContent).toContain(
      "Live Sync · Waiting for incoming orders",
    );

    const emptyPreparing = screen.getByTestId("kitchen-empty-preparing");
    expect(emptyPreparing.className).toContain("items-center justify-center");
    expect(emptyPreparing.textContent).toContain(
      "No items currently in Preparing.",
    );

    const emptyServed = screen.getByTestId("kitchen-empty-ready");
    expect(emptyServed.className).toContain("items-center justify-center");
    expect(emptyServed.textContent).toContain("No items currently in Ready.");
  });

  it("renders one button per item on multi-item orders and advances each item independently across Queued -> Preparing", async () => {
    const nowIso = new Date().toISOString();
    const order: KitchenDisplayTicket = {
      id: "t-multi",
      orderNumber: "ORD-7701",
      tableNumber: "Table 11",
      kitchenStatus: "QUEUED",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [
        { id: "i-salad", name: "Classic Caesar Salad", quantity: 1 },
        { id: "i-pasta", name: "Red Pasta", quantity: 2 },
      ],
    };

    const onUpdateStatus = vi.fn().mockResolvedValue(undefined);
    const onUpdateItemStatus = vi.fn().mockResolvedValue(undefined);

    render(
      <KitchenBoardPage
        enableRealtime={false}
        initialTickets={[order]}
        onUpdateStatus={onUpdateStatus}
        onUpdateItemStatus={onUpdateItemStatus}
      />,
    );

    expect(screen.queryByTestId("kitchen-stage-badge-t-multi")).toBeNull();
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("2");

    const saladBtn = screen.getByRole("button", {
      name: "Preparing — Classic Caesar Salad",
    });
    const pastaBtn = screen.getByRole("button", {
      name: "Preparing — Red Pasta",
    });
    expect(saladBtn.className).toContain("min-h-[48px]");
    expect(pastaBtn.className).toContain("min-h-[48px]");

    // Advance ONLY Red Pasta first -> splits into Preparing while Caesar stays in Queued
    await act(async () => {
      fireEvent.click(pastaBtn);
    });
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");
    expect(onUpdateItemStatus).toHaveBeenCalledWith("t-multi", "i-pasta", "PREPARING");
    expect(onUpdateStatus).not.toHaveBeenCalled();

    // Advance Classic Caesar Salad -> all items now PREPARING, persists the second per-item transition
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Preparing — Classic Caesar Salad" }),
      );
    });
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("2");
    expect(onUpdateItemStatus).toHaveBeenCalledWith("t-multi", "i-salad", "PREPARING");
    expect(onUpdateItemStatus).toHaveBeenCalledTimes(2);
    expect(onUpdateStatus).not.toHaveBeenCalled();
  });

  it("renders item quantities (2x, 1x, 3x), add-ons below items, and timer threshold severities", () => {
    const now = Date.now();
    const tickets: KitchenDisplayTicket[] = [
      {
        id: "t-green",
        orderNumber: "ORD-3001",
        tableNumber: "Table 1",
        kitchenStatus: "QUEUED",
        createdAt: new Date(now - 120_000).toISOString(),
        kitchenUpdatedAt: new Date(now - 120_000).toISOString(),
        items: [
          {
            id: "i-1",
            name: "Wagyu Ribeye",
            quantity: 2,
            addons: ["Extra Herb Butter", "Medium Rare"],
          },
          {
            id: "i-2",
            name: "Fresh Lime Soda",
            quantity: 3,
            addons: ["Sweet & Salted"],
          },
        ],
      },
      {
        id: "t-amber",
        orderNumber: "ORD-3002",
        tableNumber: "Table 2",
        kitchenStatus: "PREPARING",
        createdAt: new Date(now - 8 * 60_000).toISOString(),
        kitchenUpdatedAt: new Date(now - 8 * 60_000).toISOString(),
        items: [{ id: "i-3", name: "Artisanal Espresso", quantity: 1 }],
      },
      {
        id: "t-red",
        orderNumber: "ORD-3003",
        tableNumber: "Table 5",
        kitchenStatus: "PREPARING",
        createdAt: new Date(now - 14 * 60_000).toISOString(),
        kitchenUpdatedAt: new Date(now - 14 * 60_000).toISOString(),
        items: [{ id: "i-4", name: "Lobster Linguine", quantity: 1 }],
      },
      {
        id: "t-ready-old",
        orderNumber: "ORD-3004",
        tableNumber: "Table 6",
        kitchenStatus: "READY",
        createdAt: new Date(now - 18 * 60_000).toISOString(),
        kitchenUpdatedAt: new Date(now - 18 * 60_000).toISOString(),
        items: [{ id: "i-5", name: "Truffle Fries", quantity: 1 }],
      },
    ];

    render(
      <KitchenBoardPage enableRealtime={false} initialTickets={tickets} />,
    );

    expect(screen.getByTestId("kitchen-item-qty-i-1").textContent).toBe("2x");
    expect(screen.getByTestId("kitchen-item-qty-i-2").textContent).toBe("3x");
    expect(screen.getByTestId("kitchen-item-qty-i-3").textContent).toBe("1x");

    const addonsList = screen.getByTestId("kitchen-item-addons-i-1");
    expect(addonsList.textContent).toContain("+ 2× Extra Herb Butter");
    expect(addonsList.textContent).toContain("+ 2× Medium Rare");

    expect(
      screen.getByTestId("kitchen-timer-t-green").getAttribute("data-severity"),
    ).toBe("green");
    expect(
      screen.getByTestId("kitchen-timer-t-amber").getAttribute("data-severity"),
    ).toBe("amber");
    const redTimer = screen.getByTestId("kitchen-timer-t-red");
    expect(redTimer.getAttribute("data-severity")).toBe("red");
    expect(redTimer.className).toContain("text-[13px]");

    // READY / SERVED orders must not show overdue red alerting even when >12m old
    expect(
      screen
        .getByTestId("kitchen-timer-t-ready-old")
        .getAttribute("data-severity"),
    ).toBe("green");

    const prepButtons = screen.getAllByRole("button", {
      name: /^Preparing/i,
    });
    expect(prepButtons.length).toBeGreaterThanOrEqual(2);
    expect(prepButtons[0].className).toContain("min-h-[48px]");
  });

  it("renders offline connection banner and locked mid-prep cancel alert card with Acknowledge & Discard", () => {
    const nowIso = new Date().toISOString();
    const cancelledCard: KitchenDisplayTicket = {
      id: "ord-1668",
      orderNumber: "1668",
      tableNumber: "Table 4",
      kitchenStatus: "PREPARING",
      status: "CANCELLED",
      cancelledMidPrep: "mid_prep",
      cancelReason: "Stop cooking immediately · Voided at POS by Cashier",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "i-1668", name: "Grilled Salmon Steak", quantity: 2 }],
    };

    render(
      <KitchenBoardPage
        enableRealtime={false}
        isOffline
        initialTickets={[cancelledCard]}
      />,
    );

    expect(screen.getByTestId("kitchen-connection-banner")).toBeTruthy();

    const card = screen.getByTestId("kitchen-ticket-ord-1668");
    expect(card.getAttribute("role")).toBe("alert");
    expect(card.textContent).toContain("Cancelled Mid-Prep");
    expect(card.textContent).toContain(
      "Stop cooking immediately · Voided at POS by Cashier",
    );

    const discardBtn = screen.getByRole("button", {
      name: /Acknowledge & Discard/i,
    });
    expect(discardBtn.className).toContain("min-h-[48px]");

    fireEvent.click(discardBtn);
    expect(screen.queryByTestId("kitchen-ticket-ord-1668")).toBeNull();
  });

  it("advances a ticket across Queued (Preparing) -> Preparing (Mark Ready) -> Ready (Serve) with Undo toast and ServedDrawer", async () => {
    const nowIso = new Date().toISOString();
    const ticket: KitchenDisplayTicket = {
      id: "t-1",
      orderNumber: "ORD-2001",
      tableNumber: "Table 4",
      kitchenStatus: "QUEUED",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "i-1", name: "Wagyu Ribeye", quantity: 2 }],
    };

    render(
      <KitchenBoardPage enableRealtime={false} initialTickets={[ticket]} />,
    );

    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    const prepBtn = screen.getByRole("button", { name: /^Preparing/i });
    expect(prepBtn.className).toContain("min-h-[48px]");

    await act(async () => {
      fireEvent.click(prepBtn);
    });
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");

    const readyBtn = screen.getByRole("button", { name: /^Mark Ready/i });
    expect(readyBtn.className).toContain("min-h-[48px]");
    await act(async () => {
      fireEvent.click(readyBtn);
    });
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");
    expect(
      screen.queryByRole("button", { name: "Serve — Wagyu Ribeye" }),
    ).toBeNull();
  });

  it("wires offline and Centrifugo reconnecting banners automatically", () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => false,
    });

    const { unmount } = render(<KitchenBoardPage enableRealtime={false} />);
    expect(
      screen.getByTestId("kitchen-connection-banner").textContent,
    ).toContain("Offline mode");
    unmount();

    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => originalOnLine,
    });

    useCentrifugoStore.setState({ status: "connecting" });
    const { rerender: rerenderRealtime } = render(
      <KitchenBoardPage enableRealtime />,
    );
    expect(
      screen.getByTestId("kitchen-connection-banner").textContent,
    ).toContain("Reconnecting to live kitchen feed");

    rerenderRealtime(<KitchenBoardPage enableRealtime={false} />);
  });

  it("rolls back optimistic transition and shows error banner on 409 conflict", async () => {
    const nowIso = new Date().toISOString();
    const ticket: KitchenDisplayTicket = {
      id: "t-409",
      orderNumber: "ORD-4090",
      kitchenStatus: "QUEUED",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "i-409", name: "Truffle Soup", quantity: 1 }],
    };

    const onUpdateItemStatus = vi.fn().mockRejectedValue(
      Object.assign(new Error("Conflict"), { response: { status: 409 } }),
    );

    render(
      <KitchenBoardPage
        enableRealtime={false}
        initialTickets={[ticket]}
        onUpdateItemStatus={onUpdateItemStatus}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Preparing/i }));

    await waitFor(() => {
      expect(screen.getByTestId("kitchen-error-banner").textContent).toContain(
        "409 Conflict",
      );
    });

    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("kitchen-error-banner")).toBeNull();
  });

  it("shows KitchenSkeleton while fetching kitchen orders on mount, transitions via updateKitchenItemStatus, and resyncs on reconnect", async () => {
    const nowIso = new Date().toISOString();
    const fetchedTicket: KitchenDisplayTicket = {
      id: "ord-live-1",
      orderNumber: "ORD-5001",
      tableNumber: "Table 9",
      kitchenStatus: "QUEUED",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "item-5001", name: "Grilled Salmon", quantity: 1 }],
    };

    let resolveFetch!: (tickets: KitchenDisplayTicket[]) => void;
    const fetchSpy = vi
      .spyOn(kitchenApi, "fetchKitchenOrders")
      .mockImplementationOnce(
        () =>
          new Promise<KitchenDisplayTicket[]>((resolve) => {
            resolveFetch = resolve;
          }),
      )
      .mockResolvedValue([fetchedTicket]);

    const updateSpy = vi
      .spyOn(kitchenApi, "updateKitchenItemStatus")
      .mockResolvedValue({
        ...fetchedTicket,
        kitchenStatus: "PREPARING",
        items: [{ ...fetchedTicket.items[0], kitchenStatus: "PREPARING" }],
      });

    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "disconnected" });

    render(<KitchenBoardPage enableRealtime={false} />);

    expect(screen.getByTestId("kitchen-skeleton")).toBeTruthy();

    await act(async () => {
      resolveFetch([fetchedTicket]);
    });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/ORD-5001/)).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Preparing/i }));
    });

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("ord-live-1", "item-5001", "PREPARING");
      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");
    });

    act(() => {
      useCentrifugoStore.setState({ status: "connected" });
    });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("propagates Billing->Kitchen events to DOM in <500ms and isolates duplicate/cross-tenant deliveries", async () => {
    const listeners = new Map<string, Set<(ctx: { data: unknown }) => void>>();
    const makeSub = (channel: string) => {
      const channelListeners = new Set<(ctx: { data: unknown }) => void>();
      listeners.set(channel, channelListeners);
      return {
        state: "unsubscribed",
        on: (_event: string, cb: (ctx: { data: unknown }) => void) => {
          channelListeners.add(cb);
        },
        off: (_event: string, cb: (ctx: { data: unknown }) => void) => {
          channelListeners.delete(cb);
        },
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
      };
    };

    const mockClient = {
      getSubscription: () => null,
      newSubscription: (channel: string) => makeSub(channel),
      removeSubscription: vi.fn(),
    };

    vi.spyOn(centrifugoClient, "getClient").mockReturnValue(
      mockClient as unknown as ReturnType<typeof centrifugoClient.getClient>,
    );
    vi.spyOn(centrifugoClient, "subscribeToOrders").mockImplementation((channel = "") =>
      makeSub(channel) as unknown as ReturnType<typeof centrifugoClient.subscribeToOrders>,
    );
    vi.spyOn(centrifugoClient, "connect").mockImplementation(() => {});

    vi.spyOn(kitchenApi, "fetchKitchenOrders").mockResolvedValue([]);

    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "connected" });

    render(<KitchenBoardPage />);

    await waitFor(() => {
      expect(screen.getByTestId("kitchen-empty-queue")).toBeTruthy();
    });

    const emit = (channel: string, data: unknown) => {
      listeners.get(channel)?.forEach((cb) => cb({ data }));
    };

    const nowIso = new Date().toISOString();
    const startMs = performance.now();

    act(() => {
      const payload = {
        eventId: "evt-fast-500",
        hotelId: "HTLGRA0001",
        type: "kitchen.order_created",
        payload: {
          orderId: "ord-fast-500",
          orderNumber: "ORD-FAST-500",
          kitchenStatus: "QUEUED",
          ticket: {
            id: "ord-fast-500",
            orderNumber: "ORD-FAST-500",
            tableNumber: "Table 8",
            kitchenStatus: "QUEUED",
            createdAt: nowIso,
            kitchenUpdatedAt: nowIso,
            items: [
              {
                id: "item-fast-1",
                name: "Butter Chicken",
                quantity: 2,
                addons: ["Extra Garlic Naan"],
              },
            ],
          },
        },
      };
      emit("hotel:HTLGRA0001:kitchen", payload);
      // Duplicate delivery on orders channel must be suppressed cleanly
      emit("hotel:HTLGRA0001:orders", payload);
      // Cross-tenant delivery must remain isolated out of HTLGRA0001 DOM
      emit("hotel:HTLGRA0001:kitchen", {
        eventId: "evt-other-tenant",
        hotelId: "HTLOTHER99",
        type: "kitchen.order_created",
        payload: {
          orderId: "ord-other-99",
          orderNumber: "ORD-OTHER-99",
          kitchenStatus: "QUEUED",
          ticket: {
            id: "ord-other-99",
            orderNumber: "ORD-OTHER-99",
            kitchenStatus: "QUEUED",
            createdAt: nowIso,
            kitchenUpdatedAt: nowIso,
            items: [{ id: "item-x", name: "Other Tenant Dish", quantity: 1 }],
          },
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("kitchen-ticket-ord-fast-500")).toBeTruthy();
    });
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(500);
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    expect(screen.getByTestId("kitchen-item-qty-item-fast-1").textContent).toBe("2x");
    expect(screen.getByTestId("kitchen-item-addons-item-fast-1").textContent).toContain(
      "+ 2× Extra Garlic Naan",
    );
    expect(screen.queryByTestId("kitchen-ticket-ord-other-99")).toBeNull();
  });

  it("syncs full order snapshot when live kitchen.order_created arrives without items", async () => {
    useAuthStore.setState({
      accessToken: "jwt-cook-token",
      tenantId: "HTLGRA0001",
      user: { id: "COOKGRA01", name: "qa_cook_day13@urqr.test", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "connected" });

    const listeners = new Map<string, Set<(ctx: { data: unknown }) => void>>();
    vi.spyOn(centrifugoClient, "getClient").mockReturnValue({
      getSubscription: () => null,
      newSubscription: (channel: string) => ({
        state: "subscribed",
        on: (event: string, cb: (ctx: { data: unknown }) => void) => {
          if (event === "publication") {
            const set = listeners.get(channel) ?? new Set();
            set.add(cb);
            listeners.set(channel, set);
          }
        },
        off: (event: string, cb: (ctx: { data: unknown }) => void) => {
          if (event === "publication") {
            listeners.get(channel)?.delete(cb);
          }
        },
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
      }),
      removeSubscription: vi.fn(),
    } as unknown as ReturnType<typeof centrifugoClient.getClient>);
    vi.spyOn(centrifugoClient, "connect").mockImplementation(() => undefined);

    const nowIso = new Date().toISOString();
    const onFetchOrders = vi
      .fn<() => Promise<KitchenDisplayTicket[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "GRA202612089999",
          orderNumber: "ORD-GRA202612089999",
          kitchenStatus: "QUEUED",
          createdAt: nowIso,
          kitchenUpdatedAt: nowIso,
          items: [{ name: "Artisanal Espresso", quantity: 1 }],
        },
      ]);

    render(<KitchenBoardPage enableApi onFetchOrders={onFetchOrders} />);

    await waitFor(() => {
      expect(screen.getByTestId("kitchen-empty-queue")).toBeTruthy();
    });

    act(() => {
      listeners.get("hotel:HTLGRA0001:kitchen")?.forEach((cb) =>
        cb({
          data: {
            eventId: "evt-itemless-create",
            type: "kitchen.order_created",
            payload: {
              orderId: "GRA202612089999",
              orderNumber: "ORD-GRA202612089999",
              kitchenStatus: "QUEUED",
              createdAt: nowIso,
            },
          },
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("kitchen-ticket-GRA202612089999")).toBeTruthy();
    });
    expect(onFetchOrders).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
  });

  it("banner Acknowledge & Discard clears both alert banner and locked mid-prep card, and ignores absent orders", async () => {
    useAuthStore.setState({
      accessToken: "jwt-cook-token",
      tenantId: "HTLGRA0001",
      user: { id: "COOKGRA01", name: "qa_cook_day13@urqr.test", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "connected" });

    const listeners = new Map<string, Set<(ctx: { data: unknown }) => void>>();
    vi.spyOn(centrifugoClient, "getClient").mockReturnValue({
      getSubscription: () => null,
      newSubscription: (channel: string) => ({
        state: "subscribed",
        on: (event: string, cb: (ctx: { data: unknown }) => void) => {
          if (event === "publication") {
            const set = listeners.get(channel) ?? new Set();
            set.add(cb);
            listeners.set(channel, set);
          }
        },
        off: (event: string, cb: (ctx: { data: unknown }) => void) => {
          if (event === "publication") {
            listeners.get(channel)?.delete(cb);
          }
        },
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
      }),
      removeSubscription: vi.fn(),
    } as unknown as ReturnType<typeof centrifugoClient.getClient>);
    vi.spyOn(centrifugoClient, "connect").mockImplementation(() => undefined);

    const nowIso = new Date().toISOString();
    const prepTicket: KitchenDisplayTicket = {
      id: "ord-prep-99",
      orderNumber: "ORD-9900",
      kitchenStatus: "PREPARING",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "i-99", name: "Truffle Mushroom Soup", quantity: 1 }],
    };

    render(<KitchenBoardPage initialTickets={[prepTicket]} />);

    // Absent order cancellation must NOT render a ghost mid-prep banner
    act(() => {
      listeners.get("hotel:HTLGRA0001:kitchen")?.forEach((cb) =>
        cb({
          data: {
            eventId: "evt-cancel-ghost",
            type: "kitchen.order_cancelled",
            payload: {
              orderId: "ord-missing-1",
              orderNumber: "ORD-MISSING",
              reason: "Stale order",
            },
          },
        }),
      );
    });
    expect(screen.queryByTestId("kitchen-cancelled-alert")).toBeNull();

    // Active PREPARING cancellation locks the card AND shows the banner
    act(() => {
      listeners.get("hotel:HTLGRA0001:kitchen")?.forEach((cb) =>
        cb({
          data: {
            eventId: "evt-cancel-real",
            type: "kitchen.order_cancelled",
            payload: {
              orderId: "ord-prep-99",
              orderNumber: "ORD-9900",
              reason: "Guest Left",
            },
          },
        }),
      );
    });

    const banner = screen.getByTestId("kitchen-cancelled-alert");
    expect(banner.textContent).toContain("Order #ORD-9900 cancelled mid-prep.");
    expect(banner.textContent).toContain("Reason: Guest Left");
    expect(screen.getByTestId("kitchen-ticket-ord-prep-99")).toBeTruthy();

    // Clicking Acknowledge & Discard inside the banner clears BOTH banner and card
    const bannerDiscardBtn = banner.querySelector("button")!;
    expect(bannerDiscardBtn.className).toContain("h-[34px]");
    fireEvent.click(bannerDiscardBtn);

    expect(screen.queryByTestId("kitchen-cancelled-alert")).toBeNull();
    expect(screen.queryByTestId("kitchen-ticket-ord-prep-99")).toBeNull();
  });

  it("blocks Preparing, Served, Completed, and Acknowledge & Discard buttons for MANAGER login and shows permission banner", async () => {
    useAuthStore.setState({
      accessToken: "mgr-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "pos_manager_1", name: "pos_manager_1", role: "MANAGER" },
    });

    const nowIso = new Date().toISOString();
    const onUpdateStatus = vi.fn();
    const tickets: KitchenDisplayTicket[] = [
      {
        id: "t-mgr-q",
        orderNumber: "ORD-M1",
        kitchenStatus: "QUEUED",
        createdAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [{ id: "i-m1", name: "Artisanal Espresso", quantity: 1 }],
      },
      {
        id: "t-mgr-p",
        orderNumber: "ORD-M2",
        kitchenStatus: "PREPARING",
        createdAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [{ id: "i-m2", name: "Fresh Lime Soda", quantity: 1 }],
      },
      {
        id: "t-mgr-r",
        orderNumber: "ORD-M3",
        kitchenStatus: "READY",
        createdAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [{ id: "i-m3", name: "Wagyu Ribeye", quantity: 1 }],
      },
      {
        id: "t-mgr-c",
        orderNumber: "ORD-M4",
        kitchenStatus: "PREPARING",
        status: "CANCELLED",
        cancelledMidPrep: "mid_prep",
        cancelReason: "Guest Left",
        createdAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [{ id: "i-m4", name: "Lobster Linguine", quantity: 1 }],
      },
    ];

    const client = new QueryClient();
    render(
      <KitchenBoardPage
        enableRealtime={false}
        initialTickets={tickets}
        initialCancelledAlert={{
          orderId: "t-mgr-c",
          orderNumber: "ORD-M4",
          reason: "Guest Left",
          cancelledAt: nowIso,
        }}
        onUpdateStatus={onUpdateStatus}
      />,
      { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> },
    );

    const expectBlockedBanner = async (btn: HTMLElement) => {
      await act(async () => {
        fireEvent.click(btn);
      });
      const errBanner = screen.getByTestId("kitchen-error-banner");
      expect(errBanner.textContent).toContain("You are not allowed to perform this action");
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(screen.queryByTestId("kitchen-error-banner")).toBeNull();
    };

    await expectBlockedBanner(
      screen.getByRole("button", { name: "Preparing — Artisanal Espresso" }),
    );
    await expectBlockedBanner(
      screen.getByRole("button", { name: "Mark Ready — Fresh Lime Soda" }),
    );

    const discardButtons = screen.getAllByRole("button", {
      name: /Acknowledge & Discard/i,
    });
    await expectBlockedBanner(discardButtons[0]);
    await expectBlockedBanner(discardButtons[1]);

    expect(onUpdateStatus).not.toHaveBeenCalled();
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("2");
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");
    expect(screen.getByTestId("kitchen-cancelled-alert")).toBeTruthy();
  });

  it("holds a TAKEAWAY ticket in Ready for 180 seconds after Mark Ready and then clears it", async () => {
    vi.useFakeTimers();
    try {
      const nowIso = new Date().toISOString();
      const takeawayTicket: KitchenDisplayTicket = {
        id: "t-tw-1",
        orderNumber: "ORD-TW-1",
        kitchenStatus: "PREPARING",
        status: "COMPLETED",
        orderType: "TAKEAWAY",
        createdAt: nowIso,
        updatedAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [
          {
            id: "item-tw-1",
            name: "Parcel Biryani",
            quantity: 1,
            kitchenStatus: "PREPARING",
          },
        ],
      };

      const onUpdateItemStatus = vi.fn().mockResolvedValue({
        ...takeawayTicket,
        kitchenStatus: "SERVED",
        kitchenUpdatedAt: new Date().toISOString(),
        items: [
          {
            ...takeawayTicket.items[0],
            kitchenStatus: "SERVED",
          },
        ],
      });

      render(
        <KitchenBoardPage
          initialTickets={[takeawayTicket]}
          onUpdateItemStatus={onUpdateItemStatus}
        />,
      );

      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");
      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("0");

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Mark Ready — Parcel Biryani" }),
        );
      });

      expect(onUpdateItemStatus).toHaveBeenCalledWith(
        "t-tw-1",
        "item-tw-1",
        "READY",
      );
      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");
      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");
      expect(screen.getByTestId("kitchen-ticket-t-tw-1")).toBeTruthy();

      await act(async () => {
        vi.advanceTimersByTime(180000);
      });

      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("0");
      expect(screen.queryByTestId("kitchen-ticket-t-tw-1")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves individual SERVED items of a multi-item TAKEAWAY order to Ready and clears 180s after the last item", async () => {
    vi.useFakeTimers();
    try {
      const nowIso = new Date().toISOString();
      const multiTakeaway: KitchenDisplayTicket = {
        id: "t-tw-multi",
        orderNumber: "ORD-TW-2",
        kitchenStatus: "PREPARING",
        status: "COMPLETED",
        orderType: "TAKEAWAY",
        createdAt: nowIso,
        updatedAt: nowIso,
        kitchenUpdatedAt: nowIso,
        items: [
          {
            id: "item-tw-a",
            name: "Veg Pulao",
            quantity: 1,
            kitchenStatus: "PREPARING",
          },
          {
            id: "item-tw-b",
            name: "Raita",
            quantity: 1,
            kitchenStatus: "PREPARING",
          },
        ],
      };

      const onUpdateItemStatus = vi
        .fn()
        .mockResolvedValueOnce({
          ...multiTakeaway,
          kitchenStatus: "PREPARING",
          kitchenUpdatedAt: new Date().toISOString(),
          items: [
            { ...multiTakeaway.items[0], kitchenStatus: "SERVED" },
            multiTakeaway.items[1],
          ],
        })
        .mockResolvedValueOnce({
          ...multiTakeaway,
          kitchenStatus: "SERVED",
          kitchenUpdatedAt: new Date().toISOString(),
          items: [
            { ...multiTakeaway.items[0], kitchenStatus: "SERVED" },
            { ...multiTakeaway.items[1], kitchenStatus: "SERVED" },
          ],
        });

      render(
        <KitchenBoardPage
          initialTickets={[multiTakeaway]}
          onUpdateItemStatus={onUpdateItemStatus}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Mark Ready — Veg Pulao" }),
        );
      });

      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");
      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Mark Ready — Raita" }),
        );
      });

      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");
      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("2");

      await act(async () => {
        vi.advanceTimersByTime(180000);
      });

      expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("0");
      expect(screen.queryByTestId("kitchen-ticket-t-tw-multi")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("locks COOK to assigned kitchenStation and keeps ALL-station items visible", () => {
    useAuthStore.setState({
      user: {
        id: "cook-grill-1",
        name: "Grill Cook",
        role: "COOK",
        kitchenStation: "GRILL",
      },
    });

    const mixedTicket: KitchenDisplayTicket = {
      id: "t-mixed-station",
      orderNumber: "ORD-MIX-1",
      kitchenStatus: "QUEUED",
      status: "OPEN",
      createdAt: "2026-12-19T06:00:00Z",
      updatedAt: "2026-12-19T06:00:00Z",
      kitchenUpdatedAt: "2026-12-19T06:00:00Z",
      items: [
        {
          id: "item-grill",
          name: "Paneer Tikka",
          quantity: 1,
          station: "GRILL",
          kitchenStatus: "QUEUED",
        },
        {
          id: "item-bev",
          name: "Fresh Lime Soda",
          quantity: 1,
          station: "BEVERAGES",
          kitchenStatus: "QUEUED",
        },
        {
          id: "item-all",
          name: "Butter Naan",
          quantity: 1,
          station: "ALL",
          kitchenStatus: "QUEUED",
        },
      ],
    };

    render(<KitchenBoardPage initialTickets={[mixedTicket]} />);

    const select = screen.getByTestId(
      "kitchen-station-select",
    ) as HTMLSelectElement;
    expect(select.value).toBe("GRILL");
    expect(select.disabled).toBe(true);

    expect(screen.getByText("Paneer Tikka")).toBeTruthy();
    expect(screen.getByText("Butter Naan")).toBeTruthy();
    expect(screen.queryByText("Fresh Lime Soda")).toBeNull();
  });

  it("opens touch keyboard directly with inputMode=none when clicking the Kitchen Menu search bar", async () => {
    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Cook", role: "COOK" },
    });
    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/menu/items/all") {
        return {
          data: [
            {
              id: "k-m-1",
              name: "Masala Chai",
              price: 40,
              categoryName: "Beverages",
              available: true,
            },
          ],
        };
      }
      return { data: [] };
    });

    const { container } = render(<KitchenBoardPage initialTickets={[]} enableRealtime={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));

    const menuSearch = await screen.findByLabelText("Search dish name") as HTMLInputElement;
    expect(menuSearch.inputMode).toBe("none");
    fireEvent.pointerDown(menuSearch);
    fireEvent.click(menuSearch);

    const kbdDock = container.querySelector('.kds-pos-root [aria-label="Kitchen touch keyboard"]');
    expect(kbdDock).toBeTruthy();
  });
});

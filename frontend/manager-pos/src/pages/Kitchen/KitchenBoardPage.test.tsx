// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../lib/authStore";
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
  it("renders NELJA KDS headers, Online pill, Total Orders, 3 columns, and empty state", () => {
    render(<KitchenBoardPage enableRealtime={false} />);

    expect(screen.getByTestId("kitchen-board-page")).toBeTruthy();
    expect(screen.getByText("NELJA KDS")).toBeTruthy();
    expect(screen.getByTestId("kitchen-status-pill").textContent).toContain(
      "Online",
    );
    expect(screen.getByTestId("kitchen-total-orders").textContent).toContain(
      "Total Orders: 0",
    );
    expect(screen.getByText("New orders")).toBeTruthy();
    expect(screen.getByText("Preparing")).toBeTruthy();
    expect(screen.getByText("Ready to Pickup")).toBeTruthy();
    expect(screen.getByTestId("kitchen-empty-queue")).toBeTruthy();
    expect(screen.queryByTestId("kitchen-served-drawer")).toBeNull();

    const toggleBtn = screen.getByTestId("toggle-served-drawer-btn");
    expect(toggleBtn.className).toContain("min-h-[48px]");

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("kitchen-served-drawer")).toBeTruthy();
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
        kitchenStatus: "READY",
        createdAt: new Date(now - 14 * 60_000).toISOString(),
        kitchenUpdatedAt: new Date(now - 14 * 60_000).toISOString(),
        items: [{ id: "i-4", name: "Lobster Linguine", quantity: 1 }],
      },
    ];

    render(
      <KitchenBoardPage enableRealtime={false} initialTickets={tickets} />,
    );

    expect(screen.getByTestId("kitchen-total-orders").textContent).toContain(
      "Total Orders: 3",
    );
    expect(screen.getByTestId("kitchen-item-qty-i-1").textContent).toBe("2x");
    expect(screen.getByTestId("kitchen-item-qty-i-2").textContent).toBe("3x");
    expect(screen.getByTestId("kitchen-item-qty-i-3").textContent).toBe("1x");

    const addonsList = screen.getByTestId("kitchen-item-addons-i-1");
    expect(addonsList.textContent).toContain("+ Extra Herb Butter");
    expect(addonsList.textContent).toContain("+ Medium Rare");

    expect(
      screen.getByTestId("kitchen-timer-t-green").getAttribute("data-severity"),
    ).toBe("green");
    expect(
      screen.getByTestId("kitchen-timer-t-amber").getAttribute("data-severity"),
    ).toBe("amber");
    expect(
      screen.getByTestId("kitchen-timer-t-red").getAttribute("data-severity"),
    ).toBe("red");

    const checkBtn = screen.getByRole("button", {
      name: "Mark Wagyu Ribeye prepped",
    });
    expect(checkBtn.className).toContain("min-h-[48px]");
    fireEvent.click(checkBtn);
    expect(checkBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders offline pill/banner and mid-prep cancel alert with Acknowledge dismissal", () => {
    render(
      <KitchenBoardPage
        enableRealtime={false}
        isOffline
        initialCancelledAlert={{
          orderId: "ord-99",
          orderNumber: "ORD-1099",
          reason: "Guest left",
          cancelledAt: new Date().toISOString(),
        }}
      />,
    );

    expect(screen.getByTestId("kitchen-status-pill").textContent).toContain(
      "Offline",
    );
    expect(screen.getByTestId("kitchen-banners")).toBeTruthy();
    expect(screen.getByText(/Offline mode/i)).toBeTruthy();
    expect(screen.getByTestId("kitchen-cancelled-alert")).toBeTruthy();
    expect(screen.getByText(/ORD-1099 cancelled mid-prep/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect(screen.queryByTestId("kitchen-cancelled-alert")).toBeNull();
  });

  it("advances a ticket from New orders -> Preparing -> Ready to Pickup -> Done", async () => {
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
    const startBtn = screen.getByRole("button", { name: "Start Preparing" });
    expect(startBtn.className).toContain("min-h-[48px]");

    await act(async () => {
      fireEvent.click(startBtn);
    });
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");

    const readyBtn = screen.getByRole("button", { name: "Mark Ready" });
    expect(readyBtn.className).toContain("min-h-[48px]");
    await act(async () => {
      fireEvent.click(readyBtn);
    });
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");

    const doneBtn = screen.getByRole("button", { name: "Done" });
    expect(doneBtn.className).toContain("min-h-[48px]");
    await act(async () => {
      fireEvent.click(doneBtn);
    });
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("0");

    fireEvent.click(screen.getByTestId("toggle-served-drawer-btn"));
    expect(screen.getByTestId("kitchen-served-drawer").textContent).toContain(
      "#ORD-2001",
    );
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

    const onUpdateStatus = vi.fn().mockRejectedValue(
      Object.assign(new Error("Conflict"), { response: { status: 409 } }),
    );

    render(
      <KitchenBoardPage
        enableRealtime={false}
        initialTickets={[ticket]}
        onUpdateStatus={onUpdateStatus}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Start Preparing" }));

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

  it("fetches kitchen orders on mount, transitions via updateKitchenStatus by default, and resyncs on reconnect", async () => {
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

    const fetchSpy = vi
      .spyOn(kitchenApi, "fetchKitchenOrders")
      .mockResolvedValue([fetchedTicket]);
    const updateSpy = vi
      .spyOn(kitchenApi, "updateKitchenStatus")
      .mockResolvedValue({
        ...fetchedTicket,
        kitchenStatus: "PREPARING",
      });

    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });
    useCentrifugoStore.setState({ status: "disconnected" });

    render(<KitchenBoardPage enableRealtime={false} />);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText("#ORD-5001")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start Preparing" }));
    });

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("ord-live-1", "PREPARING");
      expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");
    });

    act(() => {
      useCentrifugoStore.setState({ status: "connected" });
    });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });
});

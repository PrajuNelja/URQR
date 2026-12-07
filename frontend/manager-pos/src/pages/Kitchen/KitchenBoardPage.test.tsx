// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  classifyTimerThreshold,
  evaluateKitchenTimer,
  formatElapsedTimer,
  getElapsedSeconds,
} from "./Hooks/kitchenTimer";
import type { KitchenOrderTicket } from "./Hooks/kitchenTypes";
import { KitchenBoardPage } from "./KitchenBoardPage";

afterEach(cleanup);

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
  it("renders 3-column KDS grid, empty queue state, and toggles Served drawer", () => {
    render(<KitchenBoardPage />);

    expect(screen.getByTestId("kitchen-board-page")).toBeTruthy();
    expect(screen.getByTestId("kitchen-column-queued")).toBeTruthy();
    expect(screen.getByTestId("kitchen-column-preparing")).toBeTruthy();
    expect(screen.getByTestId("kitchen-column-ready")).toBeTruthy();
    expect(screen.getByTestId("kitchen-empty-queue")).toBeTruthy();
    expect(screen.queryByTestId("kitchen-served-drawer")).toBeNull();

    const toggleBtn = screen.getByTestId("toggle-served-drawer-btn");
    expect(toggleBtn.className).toContain("min-h-[48px]");

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("kitchen-served-drawer")).toBeTruthy();
  });

  it("renders offline and mid-prep cancel banners and allows acknowledging cancel alert", () => {
    render(
      <KitchenBoardPage
        isOffline
        initialCancelledAlert={{
          orderId: "ord-99",
          orderNumber: "ORD-1099",
          reason: "Guest left",
          cancelledAt: new Date().toISOString(),
        }}
      />,
    );

    expect(screen.getByTestId("kitchen-banners")).toBeTruthy();
    expect(screen.getByText(/Offline mode/i)).toBeTruthy();
    expect(screen.getByTestId("kitchen-cancelled-alert")).toBeTruthy();
    expect(screen.getByText(/ORD-1099 cancelled mid-prep/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect(screen.queryByTestId("kitchen-cancelled-alert")).toBeNull();
  });

  it("advances a ticket from QUEUED -> PREPARING -> READY -> SERVED", () => {
    const nowIso = new Date().toISOString();
    const ticket: KitchenOrderTicket = {
      id: "t-1",
      orderNumber: "ORD-2001",
      tableLabel: "Table 4",
      kitchenStatus: "QUEUED",
      createdAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: [{ id: "i-1", name: "Wagyu Ribeye", quantity: 2 }],
    };

    render(<KitchenBoardPage initialTickets={[ticket]} />);

    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("1");
    const startBtn = screen.getByRole("button", { name: "Start Preparing" });
    expect(startBtn.className).toContain("min-h-[48px]");

    fireEvent.click(startBtn);
    expect(screen.getByTestId("kitchen-count-queued").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Mark Ready" }));
    expect(screen.getByTestId("kitchen-count-preparing").textContent).toBe("0");
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Mark Served" }));
    expect(screen.getByTestId("kitchen-count-ready").textContent).toBe("0");

    fireEvent.click(screen.getByTestId("toggle-served-drawer-btn"));
    expect(screen.getByTestId("kitchen-served-drawer").textContent).toContain(
      "#ORD-2001",
    );
  });
});

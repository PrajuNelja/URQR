// src/components/Header/CentrifugoStatusPill.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { CentrifugoStatusPill } from "./CentrifugoStatusPill";
import { getCentrifugoStatusPresentation } from "./centrifugoStatus";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";

describe("Day 10 Task 5: CentrifugoStatusPill unit tests", () => {
  beforeEach(() => {
    useCentrifugoStore.getState().setStatus("disconnected");
  });

  afterEach(() => {
    cleanup();
    useCentrifugoStore.getState().setStatus("disconnected");
  });

  it("maps each CentrifugoStatus to label, tone, and descriptive tooltip", () => {
    expect(getCentrifugoStatusPresentation("connected")).toEqual({
      label: "Live Sync",
      tone: "ready",
      tooltip: "Real-time sync connected — live order and table updates active",
    });

    expect(getCentrifugoStatusPresentation("connecting")).toEqual({
      label: "Reconnecting",
      tone: "warning",
      tooltip: "Real-time sync reconnecting — attempting to restore live updates",
    });

    expect(getCentrifugoStatusPresentation("disconnected")).toEqual({
      label: "Sync Disconnected",
      tone: "disconnected",
      tooltip: "Real-time sync disconnected — live updates paused, check connection",
    });
  });

  it("renders connected state with Live Sync label, ready tone, and connected icon", () => {
    useCentrifugoStore.getState().setStatus("connected");

    render(<CentrifugoStatusPill />);
    const pill = screen.getByRole("status");

    expect(pill.getAttribute("aria-live")).toBe("polite");
    expect(pill.getAttribute("data-status")).toBe("connected");
    expect(pill.getAttribute("data-tone")).toBe("ready");
    expect(pill.getAttribute("title")).toBe(
      "Real-time sync connected — live order and table updates active",
    );
    expect(pill.getAttribute("aria-label")).toContain("Live Sync");
    expect(screen.getByText("Live Sync")).toBeDefined();

    const dot = pill.querySelector(".urqr-network-pill__dot");
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute("aria-hidden")).toBe("true");

    const icon = pill.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("aria-label")).toBe("Centrifugo Connected");
  });

  it("renders connecting state with Reconnecting label, warning tone, and pulsing sync icon", () => {
    useCentrifugoStore.getState().setStatus("connecting");

    render(<CentrifugoStatusPill />);
    const pill = screen.getByRole("status");

    expect(pill.getAttribute("data-status")).toBe("connecting");
    expect(pill.getAttribute("data-tone")).toBe("warning");
    expect(pill.getAttribute("title")).toBe(
      "Real-time sync reconnecting — attempting to restore live updates",
    );
    expect(screen.getByText("Reconnecting")).toBeDefined();

    const icon = pill.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("aria-label")).toBe("Cloud Sync Active");
    expect(icon?.getAttribute("class")).toContain("animate-pulse");
  });

  it("renders disconnected state with Sync Disconnected label, disconnected tone, and offline icon", () => {
    useCentrifugoStore.getState().setStatus("disconnected");

    render(<CentrifugoStatusPill />);
    const pill = screen.getByRole("status");

    expect(pill.getAttribute("data-status")).toBe("disconnected");
    expect(pill.getAttribute("data-tone")).toBe("disconnected");
    expect(pill.getAttribute("title")).toBe(
      "Real-time sync disconnected — live updates paused, check connection",
    );
    expect(screen.getByText("Sync Disconnected")).toBeDefined();

    const icon = pill.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("aria-label")).toBe("Offline Buffered");
  });

  it("reactively updates status and forwards custom className", () => {
    render(<CentrifugoStatusPill className="custom-pill-class" />);
    const pill = screen.getByRole("status");

    expect(pill.className).toContain("urqr-network-pill");
    expect(pill.className).toContain("urqr-centrifugo-pill");
    expect(pill.className).toContain("custom-pill-class");
    expect(screen.getByText("Sync Disconnected")).toBeDefined();

    act(() => {
      useCentrifugoStore.getState().setStatus("connecting");
    });
    expect(pill.getAttribute("data-status")).toBe("connecting");
    expect(pill.getAttribute("data-tone")).toBe("warning");
    expect(screen.getByText("Reconnecting")).toBeDefined();

    act(() => {
      useCentrifugoStore.getState().setStatus("connected");
    });
    expect(pill.getAttribute("data-status")).toBe("connected");
    expect(pill.getAttribute("data-tone")).toBe("ready");
    expect(screen.getByText("Live Sync")).toBeDefined();
  });
});

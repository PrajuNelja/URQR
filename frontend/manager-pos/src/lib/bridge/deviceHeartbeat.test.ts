// @vitest-environment jsdom
import { createElement } from "react";
import { render, cleanup, act } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceHeartbeatSchema } from "@urqr/types";

import { useAuthStore } from "../authStore";
import { bridgeClient } from "./bridgeClient";
import {
  DEVICE_HEARTBEAT_INTERVAL_MS,
  TERMINAL_LABEL_STORAGE_KEY,
  buildDeviceHeartbeatPayload,
  sendDeviceHeartbeat,
} from "./deviceHeartbeat";
import { useDeviceHeartbeat } from "./useDeviceHeartbeat";

function HeartbeatHarness({ enabled = true }: { enabled?: boolean }) {
  useDeviceHeartbeat({ enabled });
  return null;
}

describe("V2: 30s device heartbeat reporter (POST /api/v1/devices/heartbeat)", () => {
  const server = setupServer();

  beforeAll(() => {
    server.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      accessToken: "mgr-jwt",
      user: { id: "u-mgr", name: "Manager", role: "MANAGER" },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    server.resetHandlers();
    useAuthStore.getState().clearAuth();
    localStorage.clear();
  });

  afterAll(() => {
    server.close();
  });

  it("builds a Zod-valid DeviceHeartbeat payload with terminal label and urqr-bridge state", () => {
    localStorage.setItem(TERMINAL_LABEL_STORAGE_KEY, "Counter POS 2");

    const payload = buildDeviceHeartbeatPayload({
      status: "CONNECTED",
      isOnline: true,
      printerStatus: "PRINTER_READY",
      latencyMs: 18.4,
      lastHeartbeat: Date.now(),
      reconnectAttempts: 0,
      lastMessage: "OK",
    });

    const parsed = DeviceHeartbeatSchema.parse(payload);
    expect(parsed.terminalLabel).toBe("Counter POS 2");
    expect(parsed.bridgeOnline).toBe(true);
    expect(parsed.bridgeStatus).toBe("ONLINE");
    expect(parsed.printerStatus).toBe("PRINTER_READY");
    expect(parsed.latencyMs).toBe(18);
  });

  it("posts heartbeats immediately on mount and every 30s in the background", async () => {
    vi.useFakeTimers();
    const received: unknown[] = [];

    server.use(
      http.post("*/api/v1/devices/heartbeat", async ({ request }) => {
        received.push(await request.json());
        return HttpResponse.json({ ok: true });
      }),
    );

    vi.spyOn(bridgeClient, "getState").mockReturnValue({
      status: "DISCONNECTED",
      isOnline: false,
      printerStatus: null,
      latencyMs: 0,
      lastHeartbeat: null,
      reconnectAttempts: 0,
      lastMessage: "",
    });

    render(createElement(HeartbeatHarness, { enabled: true }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(received).toHaveLength(1);
    expect(DeviceHeartbeatSchema.parse(received[0]).bridgeOnline).toBe(false);
    expect((received[0] as Record<string, unknown>).label).toBe("Counter POS");
    expect((received[0] as Record<string, unknown>).appVersion).toBe("1.0.0");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEVICE_HEARTBEAT_INTERVAL_MS);
    });
    expect(received).toHaveLength(2);
  });

  it("silently absorbs heartbeat errors (500/401/network) without throwing or clearing auth", async () => {
    server.use(
      http.post("*/api/v1/devices/heartbeat", () =>
        HttpResponse.json({ message: "Unavailable" }, { status: 500 }),
      ),
    );

    await expect(sendDeviceHeartbeat()).resolves.toBe(false);
    expect(useAuthStore.getState().accessToken).toBe("mgr-jwt");

    server.use(
      http.post("*/api/v1/devices/heartbeat", () => HttpResponse.error()),
    );
    await expect(sendDeviceHeartbeat()).resolves.toBe(false);
    expect(useAuthStore.getState().accessToken).toBe("mgr-jwt");
  });
});

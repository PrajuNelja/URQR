// @vitest-environment jsdom

import React from "react";

import {
  act,
  cleanup,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NetworkBanner } from "../../../components/NetworkBanner/NetworkBanner";

import {
  probeBackendHealth,
  resolveHealthProbeUrl,
  useNetworkStatus,
} from "./useNetworkStatus";

describe("useNetworkStatus & NetworkBanner", () => {
  beforeEach(() => {
    vi.spyOn(
      navigator,
      "onLine",
      "get",
    ).mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ==========================================
  // TEST 1 — BACKEND CONNECTION AND RECOVERY
  // ==========================================

  it("detects backend down when /actuator/health/readiness fails and recovers with urqr:backend-online", async () => {
    const backendOnlineListener = vi.fn();

    window.addEventListener(
      "urqr:backend-online",
      backendOnlineListener,
    );

    try {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(
          new TypeError("Failed to fetch"),
        )
        .mockResolvedValueOnce({
          ok: true,
        });

      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() =>
        useNetworkStatus(true),
      );

      await waitFor(() => {
        expect(result.current).toBe(false);
      });

      await act(async () => {
        window.dispatchEvent(
          new Event("focus"),
        );
      });

      await waitFor(() => {
        expect(result.current).toBe(true);
      });

      expect(
        backendOnlineListener,
      ).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(
        "urqr:backend-online",
        backendOnlineListener,
      );
    }
  });

  // ==========================================
  // TEST 2 — OFFLINE NETWORK BANNER
  // ==========================================

  it("renders NetworkBanner when browser goes offline and hides it when online", async () => {
    const onlineSpy = vi.spyOn(
      navigator,
      "onLine",
      "get",
    );

    onlineSpy.mockReturnValue(false);

    const {
      getByRole,
      queryByRole,
    } = render(
      React.createElement(NetworkBanner),
    );

    // Verify the updated offline banner.

    expect(
      getByRole("status").textContent,
    ).toMatch(/Offline/i);

    expect(
      getByRole("status").textContent,
    ).toContain(
      "Cash orders can be saved locally.",
    );

    // Restore browser connectivity.

    onlineSpy.mockReturnValue(true);

    await act(async () => {
      window.dispatchEvent(
        new Event("online"),
      );
    });

    // With no outstanding orders,
    // the NetworkBanner should disappear.

    await waitFor(() => {
      expect(
        queryByRole("status"),
      ).toBeNull();
    });
  });

  it("rejects static HTML fallback responses from readiness probes", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
      json: async () => {
        throw new SyntaxError("Unexpected token '<'");
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeBackendHealth()).resolves.toBe(false);
  });

  it("targets explicit backend readiness URL when configured and uses proxied path on :4173", () => {
    vi.stubEnv("VITE_HEALTH_PROBE_URL", "http://localhost:8080/actuator/health/readiness");
    expect(resolveHealthProbeUrl()).toBe("http://localhost:8080/actuator/health/readiness");

    vi.unstubAllEnvs();
    expect(resolveHealthProbeUrl()).toBe("/actuator/health/readiness");
  });
});
// @vitest-environment jsdom
import React from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkBanner } from "../../../components/NetworkBanner/NetworkBanner";
import { useNetworkStatus } from "./useNetworkStatus";

describe("useNetworkStatus & NetworkBanner", () => {
  beforeEach(() => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects backend down when /actuator/health/readiness fails and recovers with urqr:backend-online", async () => {
    const backendOnlineListener = vi.fn();
    window.addEventListener("urqr:backend-online", backendOnlineListener);

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useNetworkStatus(true));

    await waitFor(() => expect(result.current).toBe(false));

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(result.current).toBe(true));
    expect(backendOnlineListener).toHaveBeenCalledTimes(1);

    window.removeEventListener("urqr:backend-online", backendOnlineListener);
  });

  it("renders NetworkBanner when browser goes offline and hides it when online", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { getByText, rerender, queryByText } = render(
      React.createElement(NetworkBanner)
    );
    expect(
      getByText(/You are currently offline/i)
    ).toBeDefined();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    rerender(React.createElement(NetworkBanner));
    expect(queryByText(/You are currently offline/i)).toBeNull();
  });
});

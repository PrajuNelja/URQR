// src/components/Layout/StackingLayout.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRef } from "react";

const mockUseNetworkStatus = vi.fn<() => boolean>();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../../pages/Table_Management/Hooks/useNetworkStatus", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

import { NetworkBanner } from "../NetworkBanner/NetworkBanner";
import { PosHeader } from "../Header/PosHeader";
import { PwaInstallPrompt } from "../PWA/PwaInstallPrompt";
import { useCentrifugoStore } from "../../lib/centrifugo/centrifugoStore";
import {
  usePwaInstallStore,
  type BeforeInstallPromptEvent,
} from "../../lib/pwaInstallStore";

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
  window.dispatchEvent(new Event("resize"));
}

describe("Day 10 Stage 3: 1366x768 & 1920x1080 stacking with NetworkBanner + PosHeader + PwaInstallPrompt", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockUseNetworkStatus.mockReturnValue(true);
    useCentrifugoStore.getState().setStatus("connected");
    usePwaInstallStore.getState().resetForTest();
    document.documentElement.style.removeProperty("--pos-network-banner-height");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    queryClient.clear();
    usePwaInstallStore.getState().resetForTest();
    document.documentElement.style.removeProperty("--pos-network-banner-height");
  });

  it("stacks NetworkBanner + PosHeader + PwaInstallPrompt cleanly at 1366x768 and 1920x1080", () => {
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      setViewport(width, height);
      mockUseNetworkStatus.mockReturnValue(false);
      const searchRef = createRef<HTMLInputElement>();

      const { unmount } = render(
        <QueryClientProvider client={queryClient}>
          <NetworkBanner pendingSyncCount={2} />
          <div className="dashboard-shell pos-shared-layout">
            <PosHeader
              pathname="/pos/billing"
              searchText=""
              onSearchChange={vi.fn()}
              searchInputRef={searchRef}
              onMenuClick={vi.fn()}
              menuOpen={false}
              isKeyboardOpen={false}
              onToggleKeyboard={vi.fn()}
              onClearSearch={vi.fn()}
              onReprintLastReceipt={vi.fn()}
              canReprintLastReceipt={true}
            />
            <main className="p-4">
              <PwaInstallPrompt />
            </main>
          </div>
        </QueryClientProvider>,
      );

      expect(screen.getByTestId("network-banner")).toBeDefined();
      expect(screen.getByTestId("network-banner-pending-sync").textContent).toContain(
        "2 pending sync",
      );
      expect(
        document.documentElement.style.getPropertyValue("--pos-network-banner-height"),
      ).toBe("36px");

      expect(screen.queryByTestId("pos-reprint-f9-pill")).toBeNull();
      expect(screen.getByTestId("pwa-pill-wrapper")).toBeDefined();
      expect(screen.getByTestId("login-pwa-section")).toBeDefined();
      expect(screen.getByText("Live Sync")).toBeDefined();

      unmount();
      expect(
        document.documentElement.style.getPropertyValue("--pos-network-banner-height"),
      ).toBe("");
    }
  });

  it("handles live Centrifugo pill transitions and PWA prompt availability without layout errors", () => {
    const deferred = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
    deferred.prompt = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(deferred, "userChoice", {
      value: Promise.resolve({ outcome: "accepted", platform: "web" }),
    });

    const searchRef = createRef<HTMLInputElement>();
    render(
      <QueryClientProvider client={queryClient}>
        <PosHeader
          pathname="/pos/billing"
          searchText=""
          onSearchChange={vi.fn()}
          searchInputRef={searchRef}
          onMenuClick={vi.fn()}
          menuOpen={false}
          isKeyboardOpen={false}
          onToggleKeyboard={vi.fn()}
          onClearSearch={vi.fn()}
        />
      </QueryClientProvider>,
    );

    act(() => {
      window.dispatchEvent(deferred);
      useCentrifugoStore.getState().setStatus("connecting");
    });

    expect(screen.getByText("Reconnecting")).toBeDefined();
    expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe(
      "available",
    );

    act(() => {
      useCentrifugoStore.getState().setStatus("disconnected");
    });
    expect(screen.getByText("Sync Disconnected")).toBeDefined();

    act(() => {
      useCentrifugoStore.getState().setStatus("connected");
    });
    expect(screen.getByText("Live Sync")).toBeDefined();
  });
});

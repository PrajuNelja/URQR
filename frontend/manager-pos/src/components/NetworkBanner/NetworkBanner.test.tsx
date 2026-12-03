// src/components/NetworkBanner/NetworkBanner.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const mockUseNetworkStatus = vi.fn<() => boolean>();

vi.mock("../../pages/Table_Management/Hooks/useNetworkStatus", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

import { NetworkBanner } from "./NetworkBanner";

describe("Day 10 Stage 1 Task 3: NetworkBanner & pending-sync badge", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders nothing when online and no pending sync items exist", () => {
    mockUseNetworkStatus.mockReturnValue(true);

    render(<NetworkBanner pendingSyncCount={0} />);
    expect(screen.queryByTestId("network-banner")).toBeNull();
  });

  it("renders offline banner with accessible status role when offline", () => {
    mockUseNetworkStatus.mockReturnValue(false);

    render(<NetworkBanner />);
    const banner = screen.getByTestId("network-banner");
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.getAttribute("aria-live")).toBe("polite");
    expect(banner.getAttribute("data-online")).toBe("false");
    expect(
      screen.getByText(/You are currently offline\. Changes will be queued/i),
    ).toBeDefined();
    expect(screen.queryByTestId("network-banner-pending-sync")).toBeNull();
  });

  it("renders pending-sync badge when offline with queued orders", () => {
    mockUseNetworkStatus.mockReturnValue(false);

    render(<NetworkBanner pendingSyncCount={3} />);
    const badge = screen.getByTestId("network-banner-pending-sync");
    expect(badge.textContent).toContain("3 pending sync");
  });

  it("renders syncing banner with pending-sync badge when online with queued orders", () => {
    mockUseNetworkStatus.mockReturnValue(true);

    render(<NetworkBanner pendingSyncCount={2} />);
    const banner = screen.getByTestId("network-banner");
    expect(banner.getAttribute("data-online")).toBe("true");
    expect(screen.getByText(/Connection restored/i)).toBeDefined();
    expect(screen.getByTestId("network-banner-pending-sync").textContent).toContain(
      "2 pending sync",
    );
  });
});

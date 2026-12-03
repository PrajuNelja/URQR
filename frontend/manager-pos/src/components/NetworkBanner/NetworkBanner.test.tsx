// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkBanner } from "./NetworkBanner";

const mocks = vi.hoisted(() => ({
  online: true,
  auth: {
    tenantId: "hotel-1" as string | null,
    accessToken: "cashier-a" as string | null,
  },
  getOfflineOrders: vi.fn(),
}));

vi.mock("../../lib/authStore", () => ({
  useAuthStore: (selector: (state: typeof mocks.auth) => unknown) =>
    selector(mocks.auth),
}));

vi.mock("../../pages/Table_Management/Hooks/useNetworkStatus", () => ({
  useNetworkStatus: () => mocks.online,
}));

vi.mock("../../pages/Table_Management/Hooks/useOfflineOrderReplay", () => ({
  getOfflineQueueStoreId: (tenant: string | null, token: string | null) =>
    tenant && token ? `live:orders-v3:${tenant}:${token}` : null,
}));

vi.mock("../../lib/indexedDB/offlineOrderStorage", () => ({
  getOfflineOrders: mocks.getOfflineOrders,
}));

describe("NetworkBanner", () => {
  beforeEach(() => {
    mocks.online = true;
    mocks.auth.tenantId = "hotel-1";
    mocks.auth.accessToken = "cashier-a";
    mocks.getOfflineOrders.mockReset().mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("hides when online with no outstanding orders", async () => {
    await act(async () => {
      render(<NetworkBanner />);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows offline guidance and a zero count", async () => {
    mocks.online = false;
    render(<NetworkBanner />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "0 orders pending sync",
      ),
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Cash orders can be saved locally",
    );
    expect(screen.getByTestId("network-banner").getAttribute("data-online")).toBe(
      "false",
    );
  });

  it("counts pending and syncing but excludes synced and failed", async () => {
    mocks.online = false;
    mocks.getOfflineOrders.mockResolvedValue([
      { status: "pending" },
      { status: "syncing" },
      { status: "synced" },
      { status: "failed" },
    ]);
    render(<NetworkBanner />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "2 orders pending sync",
      ),
    );
    expect(screen.getByRole("status").textContent).toContain(
      "1 order — Failed Sync",
    );
    expect(
      screen.getByTestId("network-banner-pending-sync").textContent,
    ).toContain("2 pending sync");
  });

  it("shows outstanding orders while online without claiming replay is active", async () => {
    mocks.getOfflineOrders.mockResolvedValue([{ status: "pending" }]);
    render(<NetworkBanner />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "Online — 1 order pending sync",
      ),
    );
    expect(screen.getByTestId("network-banner").getAttribute("data-online")).toBe(
      "true",
    );
  });

  it("supports explicit pendingSyncCount prop for badge display", async () => {
    mocks.online = false;
    await act(async () => {
      render(<NetworkBanner pendingSyncCount={3} />);
    });
    expect(
      screen.getByTestId("network-banner-pending-sync").textContent,
    ).toContain("3 pending sync");
  });

  it("keeps failed orders visible when online", async () => {
    mocks.getOfflineOrders.mockResolvedValue([{ status: "failed" }]);
    render(<NetworkBanner />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("Failed Sync"),
    );
  });

  it("refreshes after a queue update and hides after confirmation", async () => {
    mocks.getOfflineOrders.mockResolvedValue([{ status: "pending" }]);
    render(<NetworkBanner />);
    await screen.findByRole("status");
    mocks.getOfflineOrders.mockResolvedValue([{ status: "synced" }]);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("isolates counts when the cashier changes", async () => {
    mocks.getOfflineOrders.mockResolvedValue([{ status: "pending" }]);
    const { rerender } = render(<NetworkBanner />);
    await screen.findByRole("status");
    expect(mocks.getOfflineOrders).toHaveBeenCalledWith(
      "live:orders-v3:hotel-1:cashier-a",
    );
    mocks.auth.accessToken = "cashier-b";
    mocks.getOfflineOrders.mockResolvedValue([]);
    await act(async () => {
      rerender(<NetworkBanner />);
    });
    expect(mocks.getOfflineOrders).toHaveBeenCalledWith(
      "live:orders-v3:hotel-1:cashier-b",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not report a false zero if IndexedDB fails", async () => {
    mocks.getOfflineOrders.mockRejectedValue(new Error("storage unavailable"));
    render(<NetworkBanner />);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "Offline queue status unavailable",
      ),
    );
    expect(screen.getByRole("status").textContent).not.toContain("0 orders");
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import HotelSettingsPage from "./HotelSettingsPage";
import { useAuthStore } from "../../../../lib/authStore";
import * as hotelSettingsApi from "../../../../lib/hotelSettingsApi";

function createWrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe("HotelSettingsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      user: { id: "mgr-1", name: "Manager", role: "MANAGER" },
    });
  });

  it("loads hotel tax settings and saves updated GST rates with applyToAllItems", async () => {
    vi.spyOn(hotelSettingsApi, "getHotelSettings").mockResolvedValue({
      hotelId: "HTLGRA0001",
      cgstRate: 2.5,
      sgstRate: 2.5,
      vatRate: 0,
      receiptHeader: "Grand Horizon",
      receiptFooter: "Visit again",
      selfCheckoutEnabled: false,
      payAtCounterEnabled: true,
    });
    const updateSpy = vi
      .spyOn(hotelSettingsApi, "updateHotelSettings")
      .mockResolvedValue({
        hotelId: "HTLGRA0001",
        cgstRate: 9,
        sgstRate: 9,
        vatRate: 0,
        receiptHeader: "Grand Horizon",
        receiptFooter: "Visit again",
        selfCheckoutEnabled: false,
        payAtCounterEnabled: true,
      });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(<HotelSettingsPage />, { wrapper: createWrapper(client) });

    const cgstInput = (await screen.findByTestId(
      "hotel-cgst-input",
    )) as HTMLInputElement;
    expect(cgstInput.value).toBe("2.5");

    fireEvent.click(screen.getByRole("button", { name: "18% (9% + 9%)" }));
    expect(cgstInput.value).toBe("9");

    fireEvent.click(screen.getByTestId("save-hotel-settings-btn"));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("HTLGRA0001", {
        cgstRate: 9,
        sgstRate: 9,
        vatRate: 0,
        receiptHeader: "Grand Horizon",
        receiptFooter: "Visit again",
        selfCheckoutEnabled: false,
        payAtCounterEnabled: true,
        applyToAllItems: true,
      });
    });

    expect(
      (await screen.findByTestId("hotel-settings-saved")).textContent,
    ).toContain("applied to all menu items");
  });
});

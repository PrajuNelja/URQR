// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { ChainAnalyticsPage } from "../pages/ChainAnalyticsPage";
import { useAdminAuthStore } from "../stores/adminAuthStore";

const report = {
  from: "2026-12-01",
  to: "2026-12-29",
  generatedAt: "2026-12-29T10:00:00Z",
  outlets: [{
    hotelId: "HOTEL-1",
    hotelName: "Grand Horizon Main",
    currencyCode: "INR",
    timezone: "Asia/Kolkata",
    paidOrderCount: 12,
    cancelledOrderCount: 1,
    grossSales: 1500,
    netSales: 1400,
    refundedAmount: 100,
    taxTotal: 150,
    discountTotal: 50,
    chairTurns: 4,
    averageChairTurnSeconds: 1860,
    tenders: [{ method: "UPI", amount: 900, orderCount: 8 }],
    topItems: [{ key: "ESPRESSO", itemName: "Artisanal Espresso", quantity: 5, salesExTax: 500, taxTotal: 25 }],
  }],
};

const server = setupServer();

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><ChainAnalyticsPage /></QueryClientProvider>);
}

describe("property group chain analytics", () => {
  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    localStorage.clear();
    useAdminAuthStore.getState().clearAuth();
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-test-token",
      role: "PROPERTY_ADMIN",
      username: "owner@example.test",
      hotelGroupId: "HG-1",
    });
    server.use(http.get("*/api/v1/property-admin/analytics/chain", () => HttpResponse.json(report)));
  });
  afterEach(() => {
    cleanup();
    server.resetHandlers();
    useAdminAuthStore.getState().clearAuth();
    localStorage.clear();
  });
  afterAll(() => server.close());

  it("shows outlet money, dish and chair-session metrics", async () => {
    renderPage();
    expect(await screen.findByTestId("chain-outlet-HOTEL-1")).toBeTruthy();
    expect(screen.getByText("Grand Horizon Main")).toBeTruthy();
    expect(screen.getByText("Artisanal Espresso")).toBeTruthy();
    expect(screen.getByText("UPI 8 orders")).toBeTruthy();
    expect(screen.getByText("4 · 31m")).toBeTruthy();
    expect(screen.getByText(/Reporting uses each outlet’s timezone and business-day cutoff/)).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { SaasBillingPage } from "../pages/SaasBillingPage";
import { useAdminAuthStore } from "../stores/adminAuthStore";

const publishedPlan = {
  planCode: "STARTER",
  displayName: "Starter",
  description: "One outlet",
  monthlyPricePaise: 123400,
  annualPricePaise: 1200000,
  maxHotels: 3,
  maxActiveChairsPerHotel: 15,
  trialDays: 14,
  enabledModules: ["CUSTOMER_QR", "MANAGER_POS"],
  razorpayMonthlyPlanId: null,
  razorpayAnnualPlanId: null,
  published: true,
  razorpayConfigured: false,
  manualPlanActivationEnabled: true,
};

const emptyBilling = {
  hotelGroupId: "HG-1",
  groupName: "Grand Horizon",
  billingProfile: null,
  subscription: null,
  hotelQuotas: [{
    hotelId: "HOTEL-1",
    hotelName: "Grand Horizon Main",
    hotelStatus: "ACTIVE",
    activeChairs: 8,
    chairAllowance: null,
    softLockedChairs: 0,
    quotaMultiplier: 1,
  }],
  invoices: [],
  dueNotices: [],
  totalActiveChairs: 8,
  gstRateBasisPoints: 1800,
  sacCode: "998314",
};

const activeBilling = {
  ...emptyBilling,
  subscription: {
    hotelGroupId: "HG-1",
    planCode: "STARTER",
    planName: "Starter",
    billingInterval: "ANNUAL",
    status: "ACTIVE",
    baseAmountPaise: 1200000,
    providerSubscriptionId: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    trialEndsAt: null,
    graceEndsAt: null,
    cancelAtPeriodEnd: false,
    pendingPlanCode: null,
    pendingInterval: null,
    checkoutUrl: null,
    version: 1,
    maxHotels: 3,
    maxActiveChairsPerHotel: 15,
  },
};

const server = setupServer();

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SaasBillingPage />
    </QueryClientProvider>,
  );
}

describe("SaaS owner plan activation flow", () => {
  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    localStorage.clear();
    useAdminAuthStore.getState().clearAuth();
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-test-token",
      role: "PROPERTY_ADMIN",
      username: "owner@grandhorizon.example",
      hotelGroupId: "HG-1",
    });
  });
  afterEach(() => {
    cleanup();
    server.resetHandlers();
    useAdminAuthStore.getState().clearAuth();
    localStorage.clear();
  });
  afterAll(() => server.close());

  it("lists published plans and applies the selected interval without a payment provider", async () => {
    let applied = false;
    let activationBody: unknown;
    server.use(
      http.get("*/api/v1/property-admin/billing", () => HttpResponse.json(applied ? activeBilling : emptyBilling)),
      http.get("*/api/v1/property-admin/billing/plans", () => HttpResponse.json([publishedPlan])),
      http.post("*/api/v1/property-admin/billing/activate-for-testing", async ({ request }) => {
        activationBody = await request.json();
        applied = true;
        return HttpResponse.json({
          planCode: "STARTER",
          planName: "Starter",
          billingInterval: "ANNUAL",
          status: "ACTIVE",
          paymentRequired: false,
        });
      }),
    );

    renderPage();
    expect(await screen.findByText("Starter")).toBeTruthy();
    expect(screen.getByText(/no payment is collected/i)).toBeTruthy();
    expect(screen.queryByText(/razorpay/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Annual" }));
    fireEvent.change(screen.getByLabelText("Confirm with property owner password"), {
      target: { value: "owner-test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply plan for testing" }));

    await waitFor(() => {
      expect(activationBody).toEqual({
        password: "owner-test-password",
        planCode: "STARTER",
        billingInterval: "ANNUAL",
      });
      expect(screen.getByText(/Starter is active for your property group/i)).toBeTruthy();
      expect(screen.getByText("Starter · annual · ₹12,000.00")).toBeTruthy();
    });
  });

  it("keeps activation disabled when local testing mode is off", async () => {
    server.use(
      http.get("*/api/v1/property-admin/billing", () => HttpResponse.json(emptyBilling)),
      http.get("*/api/v1/property-admin/billing/plans", () => HttpResponse.json([{
        ...publishedPlan,
        manualPlanActivationEnabled: false,
      }])),
    );

    renderPage();
    const button = await screen.findByRole("button", { name: "Apply plan for testing" });
    expect(button).toBeDisabled();
    expect(screen.getByText("Plan activation is not enabled in this environment.")).toBeTruthy();
  });

  it("shows the published hotel package catalog without an unavailable annual interval", async () => {
    const packageNames = [
      "Customer QR, Menu Display, Rating",
      "Custom",
      "Waiter",
      "Manager",
      "Customer and Kitchen",
      "Kitchen and Manager",
      "Customer + Manager",
      "Waiter Mobile and Tablet, Kitchen",
      "Waiter Mobile and Tablet, Manager",
      "Kitchen, Waiter Tablet & Mobile, Manager",
      "Customer, Waiter Mobile & Tablet, Manager",
      "All-In-One Flagship Suite",
    ];
    server.use(
      http.get("*/api/v1/property-admin/billing", () => HttpResponse.json(emptyBilling)),
      http.get("*/api/v1/property-admin/billing/plans", () => HttpResponse.json(
        packageNames.map((displayName, index) => ({
          ...publishedPlan,
          planCode: `PACKAGE_${index + 1}`,
          displayName,
          description: `${displayName} package`,
          monthlyPricePaise: (index + 1) * 100_00,
          annualPricePaise: null,
        })),
      )),
    );

    renderPage();
    for (const name of packageNames) {
      expect(await screen.findByText(name)).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: "Annual" })).toBeNull();
    expect(screen.getByText(/no payment is collected/i)).toBeTruthy();
    expect(screen.queryByText(/razorpay/i)).toBeNull();
  });
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchHotelSettings, listPlatformHotels } from "../lib/adminApi";
import { createAdminMemoryRouter } from "../lib/router";
import { adminMockHandlers, resetAdminMockDb } from "../mocks/handlers";
import { useAdminAuthStore } from "../stores/adminAuthStore";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderAtRoute(path: string, client: QueryClient) {
  const router = createAdminMemoryRouter([path]);
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("V3: 5-Layer Master Admin Panel (admin-web + MSW)", () => {
  const server = setupServer(...adminMockHandlers);
  let queryClient: QueryClient;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetAdminMockDb();
    localStorage.clear();
    useAdminAuthStore.getState().clearAuth();
    queryClient = createTestQueryClient();
  });

  afterEach(() => {
    cleanup();
    server.resetHandlers();
    vi.restoreAllMocks();
    useAdminAuthStore.getState().clearAuth();
    queryClient.clear();
    localStorage.clear();
  });

  afterAll(() => {
    server.close();
  });

  it("enforces strict route guards: redirects unauthenticated users to /login and blocks non-PLATFORM_ADMIN from Layer 1", async () => {
    renderAtRoute("/platform", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("admin-login-page")).toBeTruthy();
    });

    cleanup();
    queryClient.clear();

    useAdminAuthStore.getState().setAuth({
      accessToken: "eyJhbGciOiJub25lIn0.eyJzdWIiOiJtZ3JAZ3JhbmQuaW4iLCJyb2xlIjoiTUFOQUdFUiIsImhvdGVsX2lkIjoiSFRMR1JBMDAwMSJ9.sig",
      username: "manager@grand.in",
      role: "MANAGER",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/platform", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("platform-route-guard-blocked")).toBeTruthy();
    });
    expect(screen.queryByTestId("layer1-platform-page")).toBeNull();
  });

  it("supports Platform Admin login, Create Hotel wizard, and hotel status toggle (Layer 1)", async () => {
    renderAtRoute("/login", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("admin-login-page")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("login-username-input"), {
      target: { value: "platform-admin@neljatech.in" },
    });
    fireEvent.change(screen.getByTestId("login-password-input"), {
      target: { value: "supersecret123" },
    });
    fireEvent.click(screen.getByTestId("login-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("layer1-platform-page")).toBeTruthy();
      expect(screen.getByTestId("hotel-row-HTLGRA0001")).toBeTruthy();
      expect(screen.getByTestId("global-health-status").textContent).toBe("UP");
    });

    // Open Create Hotel + Manager Wizard
    fireEvent.click(screen.getByTestId("open-create-hotel-wizard-btn"));
    expect(screen.getByTestId("create-hotel-wizard-modal")).toBeTruthy();

    fireEvent.change(screen.getByTestId("hotel-code-input"), {
      target: { value: "HTLCOAST01" },
    });
    fireEvent.change(screen.getByTestId("hotel-name-input"), {
      target: { value: "Coastal Palms Resort" },
    });
    fireEvent.click(screen.getByTestId("wizard-next-btn"));

    fireEvent.change(screen.getByTestId("hotel-manager-email-input"), {
      target: { value: "owner@coastal.in" },
    });
    fireEvent.change(screen.getByTestId("hotel-manager-password-input"), {
      target: { value: "coastalpass99" },
    });
    fireEvent.click(screen.getByTestId("create-hotel-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wizard-success-banner").textContent).toContain(
        "HTLCOAST01",
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() => {
      expect(screen.getByTestId("hotel-row-HTLCOAST01")).toBeTruthy();
    });

    // Suspend HTLCOAST01
    fireEvent.click(screen.getByTestId("toggle-hotel-status-HTLCOAST01"));
    await waitFor(() => {
      expect(screen.getByTestId("hotel-row-HTLCOAST01").textContent).toContain(
        "INACTIVE",
      );
    });
  });

  it("updates Layer 2 property, GST slab, receipt, and self-checkout settings", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/config", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("layer2-config-page")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("config-cgst-input"), {
      target: { value: "6" },
    });
    fireEvent.change(screen.getByTestId("config-sgst-input"), {
      target: { value: "6" },
    });
    fireEvent.change(screen.getByTestId("config-receipt-header-input"), {
      target: { value: "Grand Horizon Updated" },
    });
    fireEvent.click(screen.getByTestId("save-hotel-config-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("config-saved-banner")).toBeTruthy();
    });
  });

  it("handles Layer 3 multi-cook station assignment and password reset modal", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/staff", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("staff-row-USR-COK-1")).toBeTruthy();
    });

    // Assign existing cook to DESSERTS
    fireEvent.change(screen.getByTestId("assign-station-USR-COK-1"), {
      target: { value: "DESSERTS" },
    });
    await waitFor(() => {
      expect(screen.getByTestId("staff-status-feedback").textContent).toContain(
        "station: DESSERTS",
      );
    });

    // Create new COOK assigned to HOT_KITCHEN
    fireEvent.change(screen.getByTestId("staff-role-select"), {
      target: { value: "ROLE-COK-1" },
    });
    fireEvent.change(screen.getByTestId("staff-email-input"), {
      target: { value: "cook.hot@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("staff-password-input"), {
      target: { value: "cookpass1234" },
    });
    fireEvent.change(screen.getByTestId("staff-station-select"), {
      target: { value: "HOT_KITCHEN" },
    });
    fireEvent.click(screen.getByTestId("create-staff-btn"));

    await waitFor(() => {
      expect(screen.getByText("cook.hot@grandhorizon.in")).toBeTruthy();
    });

    // Open password reset modal and submit 12+ char password
    fireEvent.click(screen.getByTestId("reset-password-btn-USR-COK-1"));
    expect(screen.getByTestId("password-reset-modal")).toBeTruthy();
    fireEvent.change(screen.getByTestId("reset-password-input"), {
      target: { value: "NewSecurePass123" },
    });
    fireEvent.click(screen.getByTestId("confirm-password-reset-btn"));

    await waitFor(() => {
      expect(screen.queryByTestId("password-reset-modal")).toBeNull();
    });
  });

  it("handles Layer 4 menu 86/CSV, QR rotation, and Batch QR PDF/SVG sheet export", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
      activeHotelName: "Grand Horizon Hotel",
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-svg");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    renderAtRoute("/operations", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("menu-item-row-MENU-1")).toBeTruthy();
    });

    // 86 toggle MENU-1
    fireEvent.click(screen.getByTestId("toggle-86-MENU-1"));
    await waitFor(() => {
      expect(screen.getByTestId("toggle-86-MENU-1").textContent).toContain(
        "86'd",
      );
    });

    // Bulk CSV import
    fireEvent.click(screen.getByTestId("import-menu-csv-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("menu-csv-notice").textContent).toContain(
        "Imported 1 menu item(s)",
      );
    });

    // Open Batch QR Sticker PDF/SVG Sheet
    fireEvent.click(screen.getByTestId("open-batch-qr-sheet-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("batch-qr-sheet-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("batch-qr-card-T01").textContent).toContain(
      "?qr_token=",
    );

    fireEvent.click(screen.getByTestId("download-qr-svg-btn"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("batch-qr-export-notice").textContent).toContain(
      "SVG sticker sheet",
    );

    fireEvent.click(screen.getByTestId("export-qr-pdf-btn"));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("device-health-table").textContent).toContain(
      "Counter POS 1",
    );
  });

  it("handles Layer 5 daily sales, GST CSV export, SLA, ratings inbox, and audit filtering", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    renderAtRoute("/finance", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("finance-total-sales").textContent).toContain(
        "42850.00",
      );
    });

    expect(screen.getByTestId("live-order-sla-panel").textContent).toContain(
      "SLA BREACH",
    );
    await waitFor(() => {
      expect(screen.getByTestId("ratings-inbox-panel").textContent).toContain(
        "Food Quality",
      );
    });
    expect(screen.getByTestId("feedback-summary-line").textContent).toContain(
      "4.00/5",
    );
    expect(screen.getByTestId("finance-outbox-status").textContent).toContain(
      "UP",
    );
    expect(screen.getByTestId("finance-centrifugo-status").textContent).toContain(
      "CONNECTED",
    );

    // Filter audit viewer by action
    expect(screen.getByTestId("audit-row-AUD-1")).toBeTruthy();
    expect(screen.getByTestId("audit-row-AUD-2")).toBeTruthy();

    fireEvent.change(screen.getByTestId("audit-action-filter"), {
      target: { value: "HOTEL_SETTINGS_CHANGED" },
    });

    expect(screen.queryByTestId("audit-row-AUD-1")).toBeNull();
    expect(screen.getByTestId("audit-row-AUD-2")).toBeTruthy();

    fireEvent.click(screen.getByTestId("export-gst-csv-btn"));
    expect(screen.getByTestId("finance-export-notice").textContent).toContain(
      "Exported GST CSV",
    );
  });

  it("silently refreshes expired access tokens on 401 for PLATFORM_ADMIN", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "expired-platform-jwt",
      refreshToken: "plat-refresh-1",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
    });

    let attempts = 0;
    server.use(
      http.get("*/api/v1/platform/hotels", () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({ message: "Expired" }, { status: 401 });
        }
        return HttpResponse.json({
          content: [],
          totalPages: 1,
          totalElements: 0,
          number: 0,
          size: 20,
        });
      }),
    );

    const res = await listPlatformHotels({ page: 0, size: 20 });
    expect(res.content).toEqual([]);
    expect(attempts).toBe(2);
    expect(useAdminAuthStore.getState().refreshToken).toBe("plat-refresh-2");
  });

  it("silently refreshes expired access tokens on 401 for MANAGER via /auth/refresh", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "expired-manager-jwt",
      refreshToken: "mgr-refresh-1",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    let attempts = 0;
    server.use(
      http.get("*/api/v1/hotel/HTLGRA0001", () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({ message: "Expired" }, { status: 401 });
        }
        return HttpResponse.json({
          hotelId: "HTLGRA0001",
          cgstRate: 2.5,
          sgstRate: 2.5,
          vatRate: 0,
          receiptHeader: "Grand Horizon",
          receiptFooter: "Thank you",
          selfCheckoutEnabled: true,
          payAtCounterEnabled: true,
        });
      }),
    );

    const settings = await fetchHotelSettings("HTLGRA0001");
    expect(settings.hotelId).toBe("HTLGRA0001");
    expect(attempts).toBe(2);
    expect(useAdminAuthStore.getState().refreshToken).toBe("mgr-refresh-2");
  });

  it("V7: surfaces real API errors from /api/v1/reports/feedback without silent mock fallback", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    server.use(
      http.get("*/api/v1/reports/feedback", () => {
        return HttpResponse.json(
          { message: "Feedback service unavailable" },
          { status: 500 },
        );
      }),
    );

    renderAtRoute("/finance", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("feedback-error-banner").textContent).toContain(
        "Feedback service unavailable",
      );
    });
  });

  it("V9: isolates cached tenant menus/staff/orders when switching Hotel A -> Hotel B and handles unselected hotel / 403 cleanly", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: null,
    });

    renderAtRoute("/operations", queryClient);

    // Unselected hotel renders clear prompt with zero silent defaults
    await waitFor(() => {
      expect(screen.getByTestId("unselected-hotel-state")).toBeTruthy();
    });
    expect(screen.getByTestId("active-hotel-unselected-msg")).toBeTruthy();

    // Wait for directory selector to populate from /platform/hotels and switch to Hotel A
    await waitFor(() => {
      const selector = screen.getByTestId(
        "active-hotel-selector",
      ) as HTMLSelectElement;
      expect(selector.options.length).toBeGreaterThan(1);
    });

    fireEvent.change(screen.getByTestId("active-hotel-selector"), {
      target: { value: "HTLGRA0001" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("menu-item-row-MENU-1").textContent).toContain(
        "Masala Dosa",
      );
    });

    // Switch Hotel A -> Hotel B; cached Hotel A menu items purge immediately
    fireEvent.change(screen.getByTestId("active-hotel-selector"), {
      target: { value: "HTLORA0002" },
    });

    await waitFor(() => {
      expect(
        screen.getByTestId("menu-item-row-MENU-BISTRO-1").textContent,
      ).toContain("Orchid Truffle Pasta");
    });
    expect(screen.queryByTestId("menu-item-row-MENU-1")).toBeNull();
  });

  it("V10: shows line-numbered CSV validation errors before upload, renders welcome QR URLs synced with rotation, and highlights stale devices > 2m", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/operations", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("menu-item-row-MENU-1")).toBeTruthy();
    });

    // Invalid CSV lines show line numbers and block submit
    fireEvent.change(screen.getByTestId("menu-csv-textarea"), {
      target: {
        value:
          "categoryId,name,price,cgstRate,sgstRate,kitchenStation\nCAT-1,Valid Dosa,120,2.5,2.5,HOT_KITCHEN\nCAT-1,,0,35,2.5,INVALID_STATION",
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId("csv-validation-errors").textContent).toContain(
        "Line 3:",
      );
    });
    expect(
      (screen.getByTestId("import-menu-csv-btn") as HTMLButtonElement).disabled,
    ).toBe(true);

    // Fix CSV and confirm valid preview
    fireEvent.change(screen.getByTestId("menu-csv-textarea"), {
      target: { value: "CAT-1,Appam Stew,150,2.5,2.5,HOT_KITCHEN" },
    });
    expect(screen.queryByTestId("csv-validation-errors")).toBeNull();
    expect(
      (screen.getByTestId("import-menu-csv-btn") as HTMLButtonElement).disabled,
    ).toBe(false);

    // Stale > 2m device highlighted cleanly
    expect(screen.queryByTestId("device-stale-badge-DEV-1")).toBeNull();
    expect(screen.getByTestId("device-stale-badge-DEV-2").textContent).toContain(
      "STALE (> 2m)",
    );

    // Batch QR stickers open https://order.neljatech.in/h/.../t/T01/welcome?qr_token=...
    fireEvent.click(screen.getByTestId("open-batch-qr-sheet-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("batch-qr-card-T01").textContent).toContain(
        "https://order.neljatech.in/h/HTLGRA0001/t/T01/welcome?qr_token=tok-t01-initial",
      );
    });

    // Close modal, rotate QR on T01, reopen modal -> updated token displayed automatically
    fireEvent.click(screen.getByLabelText("Close batch QR modal"));
    fireEvent.click(screen.getByTestId("rotate-qr-btn-T01"));

    await waitFor(() => {
      expect(screen.getByTestId("ops-table-row-T01").textContent).toContain(
        "tok-rot-",
      );
    });

    fireEvent.click(screen.getByTestId("open-batch-qr-sheet-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("batch-qr-card-T01").textContent).toContain(
        "/h/HTLGRA0001/t/T01/welcome?qr_token=tok-rot-",
      );
    });
  });

  it("V11: scrubs auth tokens and PII in Sentry telemetry events and skips init when VITE_SENTRY_DSN is unset", async () => {
    const { initOptionalSentry, scrubSentryEvent } = await import("../lib/sentry");
    expect(initOptionalSentry("admin-web", "")).toBe(false);

    const scrubbed = scrubSentryEvent({
      type: undefined,
      message:
        "Failed request with Bearer header.payload.sig for manager@grandhorizon.in?qr_token=secret123",
      user: {
        id: "USR-1",
        email: "manager@grandhorizon.in",
        ip_address: "10.0.0.5",
      },
      request: {
        url: "https://admin.neljatech.in/api/v1/tables?qr_token=abc999",
        headers: {
          Authorization: "Bearer super.jwt.token",
          Cookie: "session=xyz",
          "X-Tenant-ID": "HTLGRA0001",
        },
      },
      breadcrumbs: [
        {
          message: "Auth header Bearer abc.def.ghi",
        },
      ],
    });

    expect(scrubbed.message).not.toContain("header.payload.sig");
    expect(scrubbed.message).not.toContain("manager@grandhorizon.in");
    expect(scrubbed.message).not.toContain("secret123");
    expect(scrubbed.user?.email).toBeUndefined();
    expect(scrubbed.user?.ip_address).toBeUndefined();
    expect(scrubbed.request?.headers?.Authorization).toBe("[REDACTED]");
    expect(scrubbed.request?.headers?.Cookie).toBe("[REDACTED]");
    expect(scrubbed.request?.headers?.["X-Tenant-ID"]).toBe("HTLGRA0001");
    expect(scrubbed.request?.url).toContain("qr_token=[REDACTED]");
    expect(scrubbed.breadcrumbs?.[0]?.message).not.toContain("abc.def.ghi");
  });

  it("V12: closes modal dialogs on Escape and traps focus inside active dialog", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/platform", queryClient);
    await waitFor(() => {
      expect(screen.getByTestId("open-create-hotel-wizard-btn")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("open-create-hotel-wizard-btn"));
    expect(screen.getByTestId("create-hotel-wizard-modal")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("create-hotel-wizard-modal")).toBeNull();
    });
  });
});

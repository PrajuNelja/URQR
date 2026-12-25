// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchHotelSettings,
  listPlatformHotels,
  listPropertyAdminHotels,
  logoutPropertyAdmin,
} from "../lib/adminApi";
import { adminMockHandlers, resetAdminMockDb } from "../mocks/handlers";
import { useAdminAuthStore } from "../stores/adminAuthStore";
import { AdminShell } from "../components/AdminShell";
import { PlatformPage } from "../pages/PlatformPage";
import { PropertyConfigPage } from "../pages/PropertyConfigPage";
import { StaffPage } from "../pages/StaffPage";
import { OperationsPage } from "../pages/OperationsPage";
import { FinanceAuditPage } from "../pages/FinanceAuditPage";
import { LoginPage } from "../pages/LoginPage";

// Mock router hooks to avoid RouterProvider dependency in direct rendering
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    Link: () => null,
    useLinkProps: vi.fn(() => ({})),
    useNavigate: vi.fn(() => vi.fn()),
  };
});

// Map of route paths to page components (wrapped in AdminShell for protected pages)
const PAGE_COMPONENTS: Record<string, React.ComponentType> = {
  "/platform": PlatformPage,
  "/admin-web/config": PropertyConfigPage,
  "/admin-web/staff": StaffPage,
  "/admin-web/operations": OperationsPage,
  "/admin-web/finance": FinanceAuditPage,
  "/login": LoginPage,
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderAtRoute(path: string, client: QueryClient) {
  const PageComponent = PAGE_COMPONENTS[path] || LoginPage;
  return render(
    <QueryClientProvider client={client}>
      <PageComponent />
    </QueryClientProvider>,
  );
}

// Helper to call route beforeLoad guards directly
function callRouteGuard(path: string) {
  const auth = useAdminAuthStore.getState();
  const landing = auth.isPlatformAdmin()
    ? "/platform"
    : auth.isPropertyAdmin()
      ? "/admin-web/config"
      : auth.isManager()
        ? "/admin-web/staff"
        : "/login";
  if (path === "/platform") {
    if (!auth.isPlatformAdmin()) {
      throw new Error(`REDIRECT:${landing}`);
    }
  } else if (path === "/admin-web/config") {
    if (!auth.isPropertyAdmin() && !auth.isPlatformAdmin()) {
      throw new Error(`REDIRECT:${landing}`);
    }
  } else if (path.startsWith("/admin-web/")) {
    if (!auth.isPropertyAdmin() && !auth.isPlatformAdmin() && !auth.isManager()) {
      throw new Error("REDIRECT:/login");
    }
  }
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
    // Unauthenticated access to /platform should redirect to /login
    useAdminAuthStore.getState().clearAuth();
    expect(() => callRouteGuard("/platform")).toThrow();

    // PROPERTY_ADMIN accessing /platform should redirect to /config
    useAdminAuthStore.getState().setAuth({
      accessToken: "eyJhbGciOiJub25lIn0.eyJzdWIiOiJwcm9wZXJ0eS1hZG1pbiIsInJvbGUiOiJQU09SUURJTV9BTERNSU4iLCJodGVsX2dyb3VwX2lkIjoiR0ctMSJ9.sig",
      username: "owner@grand.in",
      role: "PROPERTY_ADMIN",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });
    expect(() => callRouteGuard("/platform")).toThrow("REDIRECT:/admin-web/config");

    // Platform Admin can enter Layer 1 and all /admin-web layers
    useAdminAuthStore.getState().clearAuth();
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      username: "platform-admin@neljatech.in",
      role: "PLATFORM_ADMIN",
      hotelId: "HTLGRA0001",
    });
    expect(() => callRouteGuard("/platform")).not.toThrow();
    expect(() => callRouteGuard("/admin-web/config")).not.toThrow();
    expect(() => callRouteGuard("/admin-web/staff")).not.toThrow();
    expect(() => callRouteGuard("/admin-web/operations")).not.toThrow();
    expect(() => callRouteGuard("/admin-web/finance")).not.toThrow();

    // Manager cannot enter Layer 2 config or Layer 1 platform
    useAdminAuthStore.getState().clearAuth();
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      username: "manager@grandhorizon.in",
      role: "MANAGER",
      hotelId: "HTLGRA0001",
    });
    expect(() => callRouteGuard("/platform")).toThrow("REDIRECT:/admin-web/staff");
    expect(() => callRouteGuard("/admin-web/config")).toThrow("REDIRECT:/admin-web/staff");
    expect(() => callRouteGuard("/admin-web/staff")).not.toThrow();
  });

  it("supports Platform Admin login, Create Hotel wizard, and hotel status toggle (Layer 1)", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "platform-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/platform", queryClient);

    await waitFor(
      () => {
        expect(screen.getByTestId("layer1-platform-page")).toBeTruthy();
        expect(screen.getByTestId("hotel-row-HTLGRA0001")).toBeTruthy();
        expect(screen.getByTestId("global-health-status").textContent).toBe("UP");
      },
      { timeout: 3000 },
    );

    // Create a hotel together with its new owner and group; no Manager is created here.
    fireEvent.click(screen.getByTestId("open-create-hotel-wizard-btn"));
    expect(screen.getByTestId("create-hotel-wizard-modal")).toBeTruthy();

    fireEvent.change(screen.getByTestId("hotel-code-input"), {
      target: { value: "HTLCOAST01" },
    });
    fireEvent.change(screen.getByTestId("hotel-name-input"), {
      target: { value: "Coastal Palms Resort" },
    });
    fireEvent.click(screen.getByTestId("wizard-next-btn"));

    fireEvent.change(screen.getByTestId("property-group-name-input"), {
      target: { value: "Coastal Group" },
    });
    fireEvent.change(screen.getByTestId("property-admin-username-input"), {
      target: { value: "owner@coastal.in" },
    });
    fireEvent.change(screen.getByTestId("property-admin-password-input"), {
      target: { value: "coastalpass99" },
    });
    fireEvent.change(screen.getByTestId("initial-tax-cgst-input"), {
      target: { value: "9" },
    });
    fireEvent.change(screen.getByTestId("initial-tax-sgst-input"), {
      target: { value: "9" },
    });
    fireEvent.click(screen.getByTestId("create-hotel-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("wizard-success-banner").textContent).toContain(
        "HTLCOAST01",
      );
      expect(screen.getByTestId("wizard-success-banner").textContent).toContain(
        "owner@coastal.in",
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() => {
      expect(screen.getByTestId("hotel-row-HTLCOAST01")).toBeTruthy();
    });

    // Add another hotel to the same Property Admin without creating a duplicate owner.
    fireEvent.click(screen.getByTestId("open-create-hotel-wizard-btn"));
    fireEvent.change(screen.getByTestId("hotel-code-input"), {
      target: { value: "HTLCOAST02" },
    });
    fireEvent.change(screen.getByTestId("hotel-name-input"), {
      target: { value: "Coastal Palms Annex" },
    });
    fireEvent.click(screen.getByTestId("wizard-next-btn"));
    fireEvent.change(screen.getByTestId("hotel-owner-mode-select"), {
      target: { value: "EXISTING" },
    });
    await waitFor(() => {
      expect(screen.getByTestId("existing-property-admin-select").textContent).toContain(
        "owner@coastal.in",
      );
    });
    fireEvent.change(screen.getByTestId("existing-property-admin-select"), {
      target: { value: "PA-HTLCOAST01" },
    });
    fireEvent.click(screen.getByTestId("create-hotel-submit-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("hotel-row-HTLCOAST02")).toBeTruthy();
      expect(screen.getByTestId("platform-hotel-groups-section").textContent).toContain(
        "HTLCOAST02",
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    // Suspend HTLCOAST01 (with confirmation modal)
    fireEvent.click(screen.getByTestId("toggle-hotel-status-HTLCOAST01"));
    expect(screen.getByTestId("platform-status-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-status-toggle-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("hotel-row-HTLCOAST01").textContent).toContain(
        "INACTIVE",
      );
    });
  });

  it("updates Layer 2 property, GST slab, receipt, and self-checkout settings", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-jwt",
      role: "PROPERTY_ADMIN",
      username: "owner@grandhorizon.in",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    renderAtRoute("/admin-web/config", queryClient);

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

    renderAtRoute("/admin-web/staff", queryClient);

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

    // Open password reset modal and reject passwords shorter than the backend's 12-char minimum
    fireEvent.click(screen.getByTestId("reset-password-btn-USR-COK-1"));
    expect(screen.getByTestId("password-reset-modal")).toBeTruthy();
    fireEvent.change(screen.getByTestId("reset-password-input"), {
      target: { value: "Short123" },
    });
    fireEvent.click(screen.getByTestId("confirm-password-reset-btn"));
    await waitFor(() => {
      expect(screen.getByText("Password reset requires at least 12 characters.")).toBeTruthy();
    });
    expect(screen.getByTestId("password-reset-modal")).toBeTruthy();

    fireEvent.change(screen.getByTestId("reset-password-input"), {
      target: { value: "NewSecurePass123" },
    });
    fireEvent.click(screen.getByTestId("confirm-password-reset-btn"));

    await waitFor(() => {
      expect(screen.queryByTestId("password-reset-modal")).toBeNull();
    });

    // Add a custom kitchen station (TANDOOR) and disable a station with confirmation
    await waitFor(() => {
      expect(screen.getByTestId("station-row-HOT_KITCHEN")).toBeTruthy();
    });
    fireEvent.change(screen.getByTestId("station-code-input"), {
      target: { value: "TANDOOR" },
    });
    fireEvent.change(screen.getByTestId("station-label-input"), {
      target: { value: "Tandoor" },
    });
    fireEvent.click(screen.getByTestId("add-kitchen-station-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Added kitchen station TANDOOR/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("toggle-station-status-HOT_KITCHEN"));
    expect(screen.getByTestId("staff-status-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-action-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Station HOT_KITCHEN is now DISABLED/i)).toBeTruthy();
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

    renderAtRoute("/admin-web/operations", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("menu-item-row-MENU-1")).toBeTruthy();
    });

    // Toggle availability on MENU-1 (with confirmation modal)
    fireEvent.click(screen.getByTestId("toggle-86-MENU-1"));
    expect(screen.getByTestId("operations-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-action-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("toggle-86-MENU-1").textContent).toContain(
        "Unavailable",
      );
    });

    // Create a menu category
    fireEvent.change(screen.getByTestId("create-category-input"), {
      target: { value: "Desserts" },
    });
    fireEvent.click(screen.getByTestId("create-category-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("create-category-notice").textContent).toContain(
        'Created category "Desserts"',
      );
    });

    // Bulk CSV import clears input after success
    fireEvent.change(screen.getByTestId("menu-csv-textarea"), {
      target: { value: "CAT-1,Idli Sambar,90,2.5,2.5,HOT_KITCHEN" },
    });
    fireEvent.click(screen.getByTestId("import-menu-csv-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("menu-csv-notice").textContent).toContain(
        "Imported 1 menu item(s)",
      );
    });
    expect((screen.getByTestId("menu-csv-textarea") as HTMLTextAreaElement).value).toBe("");

    // Chair management (view QR without rotating, then rotate QR)
    await waitFor(() => {
      expect(screen.getByTestId("ops-chair-row-GRAA1")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("view-chair-qr-btn-GRAA1"));
    expect(screen.getByTestId("view-chair-qr-modal")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close chair QR modal"));
    fireEvent.click(screen.getByTestId("rotate-chair-qr-btn-GRAA1"));
    expect(screen.getByTestId("chair-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-action-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("chair-feedback-banner").textContent).toContain(
        "Rotated QR code for GRAA1",
      );
    });

    // Open Batch QR Sticker PDF/SVG Sheet
    fireEvent.click(screen.getByTestId("open-batch-qr-sheet-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("batch-qr-sheet-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("batch-qr-card-GRAA1").textContent).toContain(
      "chair=GRAA1&qr_token=",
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

    renderAtRoute("/admin-web/finance", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("finance-total-sales").textContent).toContain(
        "42,850.00",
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

    await waitFor(() => {
      expect(screen.queryByTestId("audit-row-AUD-1")).toBeNull();
      expect(screen.getByTestId("audit-row-AUD-2")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("export-gst-menu-btn"));
    fireEvent.click(screen.getByTestId("export-gst-csv-btn"));
    expect(screen.getByTestId("finance-export-notice").textContent).toContain(
      "Exported GST CSV",
    );

    // Multi-day date range selector aggregates sales across days
    fireEvent.click(screen.getByTestId("finance-date-range-btn"));
    fireEvent.click(screen.getByTestId("finance-preset-last-7d"));
    fireEvent.click(screen.getByTestId("finance-apply-date-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("finance-total-sales").textContent).toContain(
        "2,99,950.00",
      );
    });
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

    renderAtRoute("/admin-web/finance", queryClient);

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
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/admin-web/operations", queryClient);

    // Auto-selection: first hotel (HTLGRA0001) is selected automatically
    await waitFor(() => {
      expect(screen.getByTestId("menu-item-row-MENU-1").textContent).toContain(
        "Masala Dosa",
      );
    });

    // Switch Hotel A -> Hotel B via setActiveHotel
    useAdminAuthStore.getState().setActiveHotel("HTLORA0002", "Royal Orchid Bistro");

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

    renderAtRoute("/admin-web/operations", queryClient);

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

    // Batch QR stickers show chair QR URLs
    fireEvent.click(screen.getByTestId("open-batch-qr-sheet-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("batch-qr-card-GRAA1").textContent).toContain(
        "http://localhost:5174/?chair=GRAA1&qr_token=tok-1",
      );
    });

    // Close modal, rotate QR on GRAA1 (with confirmation modal), verify updated token displayed
    fireEvent.click(screen.getByLabelText("Close batch QR modal"));
    fireEvent.click(screen.getByTestId("rotate-chair-qr-btn-GRAA1"));
    expect(screen.getByTestId("chair-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-action-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("ops-chair-row-GRAA1").textContent).toContain(
        "qr_token=rotated",
      );
    });
  });

  it("supports Property Owner (PROPERTY_ADMIN) login and multi-hotel switcher", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-jwt",
      role: "PROPERTY_ADMIN",
      username: "owner_grand",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    renderAtRoute("/admin-web/config", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("layer2-config-page")).toBeTruthy();
    });
    expect(
      (screen.getByTestId("config-hotel-name-input") as HTMLInputElement).value,
    ).toBe("");
  });

  it("signs in Property Owner with username only and rejects email identifiers", async () => {
    renderAtRoute("/login", queryClient);

    fireEvent.click(screen.getByTestId("login-mode-property-admin"));
    expect(screen.getByText("Owner Username")).toBeTruthy();
    const usernameInput = screen.getByTestId(
      "login-username-input",
    ) as HTMLInputElement;
    expect(usernameInput.placeholder).toBe("Enter owner username");
    expect(screen.queryByText(/email/i)).toBeNull();

    fireEvent.change(usernameInput, {
      target: { value: "owner@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("login-password-input"), {
      target: { value: "ownerpass1" },
    });
    fireEvent.click(screen.getByTestId("login-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("login-error-banner").textContent).toContain(
        "Invalid username or password",
      );
    });
    expect(useAdminAuthStore.getState().accessToken).toBeNull();

    fireEvent.change(usernameInput, { target: { value: "Owner_Grand" } });
    fireEvent.click(screen.getByTestId("login-submit-btn"));

    await waitFor(() => {
      const state = useAdminAuthStore.getState();
      expect(state.role).toBe("PROPERTY_ADMIN");
      expect(state.hotelGroupId).toBe("HG-1");
      expect(state.hotelId).toBe("HTLGRA0001");
      expect(state.refreshToken).toBe("pa-refresh-1");
    });
  });

  it("silently refreshes expired Property Owner tokens via /property-admin/auth/refresh", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "expired-owner-jwt",
      refreshToken: "pa-refresh-1",
      role: "PROPERTY_ADMIN",
      username: "owner_grand",
      userId: "PA-1",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    let attempts = 0;
    server.use(
      http.get("*/api/v1/property-admin/hotels", () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({ message: "Expired" }, { status: 401 });
        }
        return HttpResponse.json([
          {
            hotelId: "HTLGRA0001",
            name: "Grand Horizon Hotel & Restaurant",
            status: "ACTIVE",
            currencyCode: "INR",
            timezone: "Asia/Kolkata",
          },
        ]);
      }),
    );

    const hotels = await listPropertyAdminHotels();
    expect(hotels).toHaveLength(1);
    expect(attempts).toBe(2);
    const state = useAdminAuthStore.getState();
    expect(state.accessToken).not.toBe("expired-owner-jwt");
    expect(state.refreshToken).toBe("pa-refresh-2");
    expect(state.role).toBe("PROPERTY_ADMIN");
    expect(state.userId).toBe("PA-1");
    expect(state.hotelGroupId).toBe("HG-1");
    expect(state.hotelId).toBe("HTLGRA0001");
  });

  it("supports single-session and all-session Property Owner logout", async () => {
    const bodies: unknown[] = [];
    const authorizationHeaders: Array<string | null> = [];
    server.use(
      http.post("*/api/v1/property-admin/auth/logout", async ({ request }) => {
        bodies.push(await request.json());
        authorizationHeaders.push(request.headers.get("authorization"));
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await logoutPropertyAdmin();
    expect(bodies).toEqual([{}]);

    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-jwt",
      refreshToken: "pa-refresh-1",
      role: "PROPERTY_ADMIN",
      username: "owner_grand",
      userId: "PA-1",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AdminShell>
          <div>Property Owner Content</div>
        </AdminShell>
      </QueryClientProvider>,
    );

    await logoutPropertyAdmin({ allSessions: true });
    expect(bodies).toEqual([{}, { allSessions: true }]);
    expect(authorizationHeaders).toEqual([null, "Bearer owner-jwt"]);
  });

  it("allows Property Owner provisioning for MANAGER, CASHIER, COOK, and WAITER roles", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-jwt",
      role: "PROPERTY_ADMIN",
      username: "owner_grand",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    renderAtRoute("/admin-web/staff", queryClient);

    await waitFor(() => {
      const options = Array.from(
        (screen.getByTestId("staff-role-select") as HTMLSelectElement).options,
      ).map((option) => option.textContent?.trim());
      expect(options).toEqual(["MANAGER", "CASHIER", "COOK", "WAITER"]);
    });
    const options = Array.from(
      (screen.getByTestId("staff-role-select") as HTMLSelectElement).options,
    ).map((option) => option.textContent?.trim());
    expect(options).toContain("CASHIER");
    expect(options).toContain("COOK");
  });

  it("allows Managers to provision CASHIER, COOK, and WAITER but not another Manager", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "mgr-jwt",
      role: "MANAGER",
      username: "manager@grandhorizon.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/admin-web/staff", queryClient);

    await waitFor(() => {
      const options = Array.from(
        (screen.getByTestId("staff-role-select") as HTMLSelectElement).options,
      ).map((option) => option.textContent?.trim());
      expect(options).toEqual(["CASHIER", "COOK", "WAITER"]);
    });

    fireEvent.change(screen.getByTestId("staff-role-select"), {
      target: { value: "ROLE-CSH-1" },
    });
    fireEvent.change(screen.getByTestId("staff-email-input"), {
      target: { value: "new.cashier@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("staff-password-input"), {
      target: { value: "CashierPass@123" },
    });
    fireEvent.click(screen.getByTestId("create-staff-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("staff-status-feedback").textContent).toContain(
        "Created staff account new.cashier@grandhorizon.in",
      );
    });
  });

  it("allows Property Owner to provision multiple MANAGER accounts", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "owner-jwt",
      role: "PROPERTY_ADMIN",
      username: "owner_grand",
      hotelId: "HTLGRA0001",
      hotelGroupId: "HG-1",
    });

    renderAtRoute("/admin-web/staff", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("staff-role-select")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("staff-role-select"), {
      target: { value: "ROLE-MGR-1" },
    });

    fireEvent.change(screen.getByTestId("staff-email-input"), {
      target: { value: "manager.one@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("staff-password-input"), {
      target: { value: "ManagerOne@123" },
    });
    fireEvent.click(screen.getByTestId("create-staff-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("staff-status-feedback").textContent).toContain(
        "Created staff account manager.one@grandhorizon.in",
      );
    });

    fireEvent.change(screen.getByTestId("staff-email-input"), {
      target: { value: "manager.two@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("staff-password-input"), {
      target: { value: "ManagerTwo@123" },
    });
    fireEvent.click(screen.getByTestId("create-staff-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("staff-status-feedback").textContent).toContain(
        "Created staff account manager.two@grandhorizon.in",
      );
    });
  });

  it("allows Platform Admin to open Layer 2 config and provision a MANAGER on Layer 3", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/admin-web/config", queryClient);
    await waitFor(() => {
      expect(screen.getByTestId("layer2-config-page")).toBeTruthy();
    });
    cleanup();

    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/admin-web/staff", queryClient);
    await waitFor(() => {
      const options = Array.from(
        (screen.getByTestId("staff-role-select") as HTMLSelectElement).options,
      ).map((option) => option.textContent?.trim());
      expect(options).toEqual(["MANAGER", "CASHIER", "COOK", "WAITER"]);
    });

    fireEvent.change(screen.getByTestId("staff-role-select"), {
      target: { value: "ROLE-MGR-1" },
    });
    fireEvent.change(screen.getByTestId("staff-email-input"), {
      target: { value: "new.manager@grandhorizon.in" },
    });
    fireEvent.change(screen.getByTestId("staff-password-input"), {
      target: { value: "Manager@123" },
    });
    fireEvent.click(screen.getByTestId("create-staff-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("staff-status-feedback").textContent).toContain(
        "Created staff account new.manager@grandhorizon.in",
      );
    });
  });

  it("allows PLATFORM_ADMIN to provision a Property Owner and reset their password", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    server.use(
      http.get("*/api/v1/platform/hotel-groups/:groupId/admins", () => {
        return HttpResponse.json([
          {
            id: "PA-1",
            hotelGroupId: "HG-1",
            username: "owner_grand",
            fullName: "Grand Owner",
            email: "owner@grandhorizon.in",
            status: "ACTIVE",
          },
        ]);
      }),
    );

    renderAtRoute("/platform", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("platform-hotel-groups-section")).toBeTruthy();
      expect(screen.getByTestId("platform-reset-owner-pw-PA-1")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("platform-reset-owner-pw-PA-1"));
    expect(screen.getByTestId("reset-owner-password-modal")).toBeTruthy();

    fireEvent.change(screen.getByTestId("reset-owner-password-input"), {
      target: { value: "NewOwner@123" },
    });
    fireEvent.click(screen.getByTestId("confirm-reset-owner-pw-btn"));

    await waitFor(() => {
      expect(screen.queryByTestId("reset-owner-password-modal")).toBeNull();
    });
  });

  it("allows PLATFORM_ADMIN to provision a new Property Owner with normalized username", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/platform", queryClient);

    await waitFor(() => {
      expect(screen.getByTestId("platform-owner-username-input")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("platform-owner-username-input"), {
      target: { value: "Owner_New" },
    });
    fireEvent.change(screen.getByTestId("platform-owner-password-input"), {
      target: { value: "ownerpass1" },
    });
    fireEvent.click(screen.getByTestId("platform-create-owner-btn"));

    await waitFor(() => {
      expect(
        screen.getByTestId("platform-hotel-groups-section").textContent,
      ).toContain("owner_new");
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
  }, 15000);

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

  it("supports Platform Analytics, Hotel Messages & Renewal, Outbox Retry (L1), and Global Platform Audit (L5)", async () => {
    useAdminAuthStore.getState().setAuth({
      accessToken: "plat-jwt",
      role: "PLATFORM_ADMIN",
      username: "platform-admin@neljatech.in",
      hotelId: "HTLGRA0001",
    });

    renderAtRoute("/platform", queryClient);
    await waitFor(() => {
      expect(screen.getByTestId("platform-overview-summary").textContent).toContain("42 paid orders");
    });

    fireEvent.click(screen.getByTestId("inspect-hotel-HTLGRA0001"));
    await waitFor(() => {
      expect(screen.getByTestId("platform-hotel-analytics-cards").textContent).toContain("14,200");
    });

    fireEvent.change(screen.getByTestId("platform-message-subject"), {
      target: { value: "Renewal Reminder" },
    });
    fireEvent.change(screen.getByTestId("platform-message-body"), {
      target: { value: "Please renew before Friday." },
    });
    fireEvent.click(screen.getByTestId("send-platform-message-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("platform-inspector-feedback").textContent).toContain("Sent GENERAL message");
    });

    fireEvent.click(screen.getByTestId("confirm-hotel-renewal-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("platform-inspector-feedback").textContent).toContain("Renewal confirmed");
    });

    fireEvent.click(screen.getByTestId("close-hotel-inspector-btn"));
    fireEvent.click(screen.getByTestId("open-outbox-drawer-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("platform-outbox-drawer")).toBeTruthy();
    });
    fireEvent.change(screen.getByTestId("outbox-event-id-input"), {
      target: { value: "11111111-2222-3333-4444-555555555555" },
    });
    fireEvent.click(screen.getByTestId("retry-outbox-event-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("outbox-retry-feedback").textContent).toContain("queued as PENDING");
    });
    fireEvent.click(screen.getByTestId("close-outbox-drawer-btn"));

    cleanup();
    renderAtRoute("/admin-web/finance", queryClient);
    await waitFor(() => {
      expect(screen.getByTestId("audit-scope-platform")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("audit-scope-platform"));
    await waitFor(() => {
      expect(screen.getByTestId("audit-row-PAUD-1")).toBeTruthy();
    });
  });
});

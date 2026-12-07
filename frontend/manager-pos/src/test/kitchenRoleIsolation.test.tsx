// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "../components/Notification/NotificationProvider";

vi.mock("../pages/Table_Management/Components/ManagerLogin", () => ({
  default: () => <div data-testid="login-page">Login Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Billing/Billing", () => ({
  default: () => <div data-testid="billing-page">Billing Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Dashboard/Dashboard", () => ({
  default: () => <div data-testid="dashboard-page">Dashboard Page</div>,
}));

vi.mock("../pages/Table_Management/Components/MenuManagement/MenuManagementPage", () => ({
  default: () => <div data-testid="menu-page">Menu Page</div>,
}));

vi.mock("../components/Layout/PosLayout", () => ({
  default: () => (
    <div data-testid="pos-layout">
      <Outlet />
    </div>
  ),
}));

async function renderRouterAt(
  path: string,
  authState?: {
    accessToken: string | null;
    tenantId: string | null;
    user: { id: string; name: string; role: string } | null;
  },
) {
  vi.resetModules();
  window.history.pushState({}, "", path);
  const { useAuthStore } = await import("../lib/authStore");
  if (authState) {
    useAuthStore.setState(authState);
  } else {
    useAuthStore.getState().clearAuth();
  }
  const { default: AppRouter } = await import("../AppRouter");
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <AppRouter />
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe("Phase 2 Day 1: /kitchen Route & COOK Role Isolation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users from /kitchen to /login", async () => {
    await renderRouterAt("/kitchen");

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/login");
  });

  it("redirects CASHIER away from /kitchen to /pos/billing", async () => {
    await renderRouterAt("/kitchen", {
      accessToken: "cashier-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-csh", name: "Cashier", role: "CASHIER" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("billing-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/pos/billing");
  });

  it("allows COOK and MANAGER on /kitchen inside PosLayout", async () => {
    await renderRouterAt("/kitchen", {
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId("kitchen-board-page")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(window.location.pathname).toBe("/kitchen");

    cleanup();

    await renderRouterAt("/kitchen", {
      accessToken: "mgr-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-mgr", name: "Manager", role: "MANAGER" },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId("kitchen-board-page")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(window.location.pathname).toBe("/kitchen");
  }, 15000);

  it("isolates COOK away from /, /login, /pos/billing, /pos/dashboard, and /pos/menu to /kitchen", async () => {
    const cookAuth = {
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    };

    for (const restrictedPath of [
      "/",
      "/login",
      "/pos/billing",
      "/pos/dashboard",
      "/pos/menu",
    ]) {
      await renderRouterAt(restrictedPath, cookAuth);
      await waitFor(
        () => {
          expect(screen.getByTestId("kitchen-board-page")).toBeInTheDocument();
        },
        { timeout: 5000 },
      );
      expect(window.location.pathname).toBe("/kitchen");
      cleanup();
    }
  }, 15000);

  it("auto-redirects COOK to /kitchen on login in ManagerLogin", async () => {
    vi.resetModules();
    vi.doUnmock("../pages/Table_Management/Components/ManagerLogin");
    const mockNavigate = vi.fn();
    const mockPost = vi.fn().mockResolvedValueOnce({
      data: {
        accessToken:
          "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJjb29rLTAxIiwidGVuYW50X2lkIjoiSFRMR1JBMDAwMSIsInJvbGUiOiJDT09LIiwiZXhwIjoxOTAwMDAwMDAwLCJ1c2VybmFtZSI6ImNoZWZfMDEifQ.sig",
        tokenType: "Bearer",
      },
    });

    vi.doMock("@tanstack/react-router", () => ({
      useNavigate: () => mockNavigate,
      useSearch: () => ({ redirect: "/pos/billing" }),
    }));
    vi.doMock("../lib/apiClient", () => ({
      apiClient: {
        get: vi.fn().mockResolvedValue({ data: { matched: false } }),
        post: mockPost,
      },
    }));

    const { default: ManagerLogin } = await import(
      "../pages/Table_Management/Components/ManagerLogin"
    );

    const { container } = render(<ManagerLogin />);
    const usernameInput = container.querySelector('input[name="username"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;

    fireEvent.change(usernameInput, { target: { value: "chef_01" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));

    await waitFor(
      () => {
        expect(mockNavigate).toHaveBeenCalledWith({ to: "/kitchen" });
      },
      { timeout: 3000 },
    );
  });
});

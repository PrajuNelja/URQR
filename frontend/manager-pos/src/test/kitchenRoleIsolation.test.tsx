// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet } from "@tanstack/react-router";
import { KitchenOrderTicketSchema } from "@urqr/types";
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

vi.mock("../pages/Kitchen/KitchenBoardPage", () => ({
  default: () => <div data-testid="kitchen-board-page">Kitchen Board Page</div>,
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
    vi.doUnmock("@tanstack/react-router");
    vi.doUnmock("../lib/apiClient");
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users from /kitchen to /login with redirect query", async () => {
    await renderRouterAt("/kitchen");

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/login");
    expect(window.location.search).toContain("redirect=%2Fkitchen");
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

  it("allows MANAGER across all 4 routes (/pos/billing, /pos/dashboard, /pos/menu, /kitchen)", async () => {
    const managerAuth = {
      accessToken: "mgr-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-mgr", name: "Manager", role: "ROLE_MANAGER" },
    };

    const routes: Array<{ path: string; testId: string }> = [
      { path: "/pos/billing", testId: "billing-page" },
      { path: "/pos/dashboard", testId: "dashboard-page" },
      { path: "/pos/menu", testId: "menu-page" },
      { path: "/kitchen", testId: "kitchen-board-page" },
    ];

    for (const route of routes) {
      await renderRouterAt(route.path, managerAuth);
      await waitFor(
        () => {
          expect(screen.getByTestId(route.testId)).toBeInTheDocument();
        },
        { timeout: 5000 },
      );
      expect(window.location.pathname).toBe(route.path);
      cleanup();
    }
  }, 15000);

  it("isolates COOK and ROLE_COOK away from /, /login, /pos, /dashboard, /pos/billing, /pos/dashboard, and /pos/menu to /kitchen", async () => {
    for (const role of ["COOK", "ROLE_COOK"]) {
      const cookAuth = {
        accessToken: "cook-jwt",
        tenantId: "HTLGRA0001",
        user: { id: "u-cook", name: "Chef", role },
      };

      for (const restrictedPath of [
        "/",
        "/login",
        "/pos",
        "/dashboard",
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
        expect(screen.queryByTestId("billing-page")).not.toBeInTheDocument();
        expect(screen.queryByTestId("dashboard-page")).not.toBeInTheDocument();
        expect(screen.queryByTestId("menu-page")).not.toBeInTheDocument();
        cleanup();
      }
    }
  }, 30000);

  it("auto-redirects COOK and ROLE_COOK to /kitchen on login in ManagerLogin even when redirect points to /pos/*", async () => {
    const claimVariants = [
      (role: string) => ({
        sub: "cook-01",
        tenant_id: "HTLGRA0001",
        role,
        exp: 1900000000,
        username: "chef_01",
      }),
      (role: string) => ({
        sub: "chef_01",
        uid: "COOKGRA01",
        hotel_id: "HTLGRA0001",
        roles: [role],
        token_type: "access",
        exp: 1900000000,
      }),
    ];

    for (const role of ["COOK", "ROLE_COOK"]) {
      for (const buildClaims of claimVariants) {
        vi.resetModules();
        vi.doUnmock("../pages/Table_Management/Components/ManagerLogin");
        const mockNavigate = vi.fn();
        const payload = btoa(JSON.stringify(buildClaims(role)));
        const mockPost = vi.fn().mockResolvedValueOnce({
          data: {
            accessToken: `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.sig`,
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
        cleanup();
      }
    }
  }, 20000);

  it("enforces PosSidebar role guards and Alt+1..4 navigation shortcuts for COOK, MANAGER, and CASHIER", async () => {
    vi.resetModules();
    const mockNavigate = vi.fn();

    interface MockLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
      children?: ReactNode;
      to: string;
      activeProps?: unknown;
      activeOptions?: unknown;
    }

    vi.doMock("@tanstack/react-router", () => ({
      Link: ({ children, to, activeProps, activeOptions, ...props }: MockLinkProps) => {
        void activeProps;
        void activeOptions;
        return (
          <a href={to} {...props}>
            {children}
          </a>
        );
      },
      useNavigate: () => mockNavigate,
    }));

    const { useAuthStore } = await import("../lib/authStore");
    const { PosSidebar } = await import("../components/SideBar/PosSidebar");

    const queryClient = new QueryClient();

    // 1. COOK sees only Kitchen link and cannot trigger POS shortcuts
    useAuthStore.setState({
      accessToken: "cook-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-cook", name: "Chef", role: "COOK" },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("link", { name: /^Kitchen$/i })).toHaveAttribute("href", "/kitchen");
    expect(screen.queryByRole("link", { name: /^Billing$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Dashboard$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Menu$/i })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "b", altKey: true });
    fireEvent.keyDown(window, { key: "d", altKey: true });
    fireEvent.keyDown(window, { key: "m", altKey: true });
    fireEvent.keyDown(window, { key: "1", altKey: true });
    fireEvent.keyDown(window, { key: "2", altKey: true });
    fireEvent.keyDown(window, { key: "3", altKey: true });
    expect(mockNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "4", altKey: true });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/kitchen" });

    // 2. MANAGER sees all 4 nav links and can jump via Alt+1..4
    mockNavigate.mockReset();
    useAuthStore.setState({
      accessToken: "mgr-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-mgr", name: "Manager", role: "MANAGER" },
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosSidebar />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("link", { name: /^Billing$/i })).toHaveAttribute("href", "/pos/billing");
    expect(screen.getByRole("link", { name: /^Dashboard$/i })).toHaveAttribute("href", "/pos/dashboard");
    expect(screen.getByRole("link", { name: /^Menu$/i })).toHaveAttribute("href", "/pos/menu");
    expect(screen.getByRole("link", { name: /^Kitchen$/i })).toHaveAttribute("href", "/kitchen");

    fireEvent.keyDown(window, { key: "1", altKey: true });
    fireEvent.keyDown(window, { key: "2", altKey: true });
    fireEvent.keyDown(window, { key: "3", altKey: true });
    fireEvent.keyDown(window, { key: "4", altKey: true });
    expect(mockNavigate).toHaveBeenNthCalledWith(1, { to: "/pos/billing" });
    expect(mockNavigate).toHaveBeenNthCalledWith(2, { to: "/pos/dashboard" });
    expect(mockNavigate).toHaveBeenNthCalledWith(3, { to: "/pos/menu" });
    expect(mockNavigate).toHaveBeenNthCalledWith(4, { to: "/kitchen" });

    // 3. CASHIER sees Billing & Dashboard only (no Menu, no Kitchen) and Alt+4 is blocked
    mockNavigate.mockReset();
    useAuthStore.setState({
      accessToken: "cashier-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-csh", name: "Cashier", role: "CASHIER" },
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosSidebar />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("link", { name: /^Billing$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Dashboard$/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Menu$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Kitchen$/i })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "3", altKey: true });
    fireEvent.keyDown(window, { key: "4", altKey: true });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("aligns KitchenOrderTicketSchema with backend KitchenOrderTicketDto and nullable optional item fields", () => {
    const backendMinimalDto = {
      id: "ORDGRA202612080001",
      orderNumber: "ORD-20261208-0001",
      items: [{ name: "Masala Dosa", quantity: 2 }],
      notes: null,
      kitchenStatus: "QUEUED",
      createdAt: "2026-12-08T05:30:00Z",
      kitchenUpdatedAt: null,
    };

    expect(KitchenOrderTicketSchema.parse(backendMinimalDto)).toEqual(backendMinimalDto);

    const nullableOptionalDto = {
      ...backendMinimalDto,
      urgent: null,
      items: [
        {
          id: null,
          menuItemId: null,
          name: "Masala Dosa",
          quantity: 2,
          notes: null,
          addons: null,
        },
      ],
    };

    expect(KitchenOrderTicketSchema.parse(nullableOptionalDto)).toEqual({
      ...backendMinimalDto,
      items: [
        {
          menuItemId: null,
          name: "Masala Dosa",
          quantity: 2,
          notes: null,
          addons: null,
        },
      ],
    });
  });
});

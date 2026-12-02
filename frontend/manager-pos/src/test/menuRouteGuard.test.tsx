// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../pages/Table_Management/Components/ManagerLogin", () => ({
  default: () => <div data-testid="login-page">Login Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Billing/Billing", () => ({
  default: () => <div data-testid="billing-page">Billing Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Dashboard/Dashboard", () => ({
  default: () => <div data-testid="dashboard-page">Dashboard Page</div>,
}));

vi.mock("../components/Showcase/Showcase", () => ({
  default: () => <div data-testid="showcase-page">Showcase Page</div>,
}));

vi.mock("../components/Layout/PosLayout", () => ({
  default: () => (
    <div data-testid="pos-layout">
      <Outlet />
    </div>
  ),
}));

async function renderAppAt(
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
      <AppRouter />
    </QueryClientProvider>,
  );
}

describe("/pos/menu route guard & category selection", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users from /pos/menu to /login", async () => {
    await renderAppAt("/pos/menu");

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/login");
  });

  it("redirects non-MANAGER roles (e.g. CASHIER) from /pos/menu to /pos/billing", async () => {
    await renderAppAt("/pos/menu", {
      accessToken: "cashier-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-2", name: "Cashier", role: "CASHIER" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("billing-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/pos/billing");
  });

  it("allows MANAGER role (case-insensitive) to render MenuManagementPage on /pos/menu", async () => {
    await renderAppAt("/pos/menu", {
      accessToken: "manager-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-1", name: "Manager", role: "manager" },
    });

    await waitFor(() => {
      expect(screen.getByTestId("pos-layout")).toBeInTheDocument();
      expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/pos/menu");
  });

  it("updates category selection state and filters items dynamically", async () => {
    const { default: MenuManagementPage } = await import(
      "../pages/Table_Management/Components/MenuManagement/MenuManagementPage"
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MenuManagementPage />
      </QueryClientProvider>,
    );

    const drinksTab = screen.getByRole("tab", { name: /Drinks/i });
    fireEvent.click(drinksTab);

    expect(drinksTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Artisanal Espresso")).toBeInTheDocument();
    expect(screen.getByText("Fresh Lime Soda")).toBeInTheDocument();
    expect(screen.queryByText("Truffle Mushroom Soup")).not.toBeInTheDocument();

    const startersTab = screen.getByRole("tab", { name: /Starters/i });
    fireEvent.click(startersTab);
    expect(startersTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("No matching menu items")).toBeInTheDocument();
  });
});

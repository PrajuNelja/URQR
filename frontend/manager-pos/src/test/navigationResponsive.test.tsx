// src/test/navigationResponsive.test.tsx
// @vitest-environment jsdom
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { PosSidebar } from "../components/SideBar/PosSidebar";
import { useAuthStore } from "../lib/authStore";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

interface MockRouterLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  children?: ReactNode;
  to: string;
  activeProps?: unknown;
  activeOptions?: { exact?: boolean; includeSearch?: boolean };
}

// Mock router navigate
const mockNavigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    className,
    activeProps,
    activeOptions,
    ...props
  }: MockRouterLinkProps) => {
    void activeProps;
    return (
      <a
        href={to}
        data-include-search={String(activeOptions?.includeSearch ?? true)}
        className={className}
        {...props}
      >
        {children}
      </a>
    );
  },
  useNavigate: () => mockNavigate,
}));

describe("Day 7 Afternoon Tasks 2 & 3: Navigation flow and responsive layout readiness", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useAuthStore.getState().clearAuth();
  });

  it("renders PosSidebar with Billing and Dashboard links", () => {
    render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} />
      </QueryClientProvider>
    );

    const billingLink = screen.getByRole("link", { name: /^Billing$/i });
    const dashboardLink = screen.getByRole("link", { name: /^Dashboard$/i });

    expect(billingLink.getAttribute("href")).toBe("/pos/billing");
    expect(dashboardLink.getAttribute("href")).toBe("/pos/dashboard");
  });

  it("preserves auth state across navigation and clears it completely on confirmed logout", async () => {
    useAuthStore.setState({
      accessToken:
        "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtZ3ItMDEiLCJ0ZW5hbnRfaWQiOiJob3RlbC0wMSIsInJvbGUiOiJNQU5BR0VSIiwiZXhwIjoxOTAwMDAwMDAwfQ.sig",
      refreshToken: "active-refresh-jwt",
      tenantId: "hotel-01",
      user: { id: "mgr-01", name: "pos_manager_1", role: "MANAGER" },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} />
      </QueryClientProvider>
    );

    // Auth remains intact while browsing
    expect(useAuthStore.getState().isAuthenticated()).toBe(true);

    // Trigger logout confirmation
    const logoutBtn = screen.getByRole("button", { name: /^Logout$/i });
    fireEvent.click(logoutBtn);

    // Confirm dialog appears
    const confirmLogoutBtn = screen.getByRole("button", { name: /^Log Out$/i });
    fireEvent.click(confirmLogoutBtn);

    // Auth cleared and navigated to /login
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/login", replace: true });
  });

  it("applies collapsed CSS modifier class when sidebar is collapsed", () => {
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={true} />
      </QueryClientProvider>
    );

    const aside = container.querySelector("aside");
    expect(aside?.classList.contains("dashboard-sidebar--collapsed")).toBe(true);
  });

  it("maintains aligned nav links and Logout control in both expanded and collapsed PosSidebar states", () => {
    const { container, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} />
      </QueryClientProvider>
    );

    const navLinks = container.querySelectorAll(".dashboard-sidebar-nav .dashboard-nav-link");
    expect(navLinks).toHaveLength(2);
    navLinks.forEach((link) => {
      expect(link.querySelector("svg")).not.toBeNull();
      expect(link.querySelector("span")?.textContent?.trim()).toBeTruthy();
    });

    const logoutBtn = screen.getByRole("button", { name: /^Logout$/i });
    expect(logoutBtn.classList.contains("dashboard-nav-link")).toBe(true);
    expect(logoutBtn.classList.contains("dashboard-logout-button")).toBe(true);
    expect(logoutBtn.querySelector("svg")).not.toBeNull();

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={true} />
      </QueryClientProvider>
    );

    const collapsedAside = container.querySelector("aside#pos-sidebar");
    expect(collapsedAside?.classList.contains("dashboard-sidebar")).toBe(true);
    expect(collapsedAside?.classList.contains("dashboard-sidebar--collapsed")).toBe(true);
    expect(screen.getByRole("link", { name: /^Billing$/i })).toBeDefined();
    expect(screen.getByRole("link", { name: /^Dashboard$/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Logout$/i })).toBeDefined();
  });

  it("shows Menu link (/pos/menu) and Alt+M shortcut for MANAGER, and hides it for CASHIER", () => {
    mockNavigate.mockReset();

    useAuthStore.setState({
      accessToken: "mgr-jwt",
      user: { id: "mgr-01", name: "pos_manager_1", role: "MANAGER" },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} />
      </QueryClientProvider>
    );

    const menuLink = screen.getByRole("link", { name: /^Menu$/i });
    expect(menuLink.getAttribute("href")).toBe("/pos/menu");
    expect(menuLink.getAttribute("title")).toBe("Menu (Alt+M)");

    fireEvent.keyDown(window, { key: "m", altKey: true });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/pos/menu" });

    mockNavigate.mockReset();
    useAuthStore.setState({
      accessToken: "cashier-jwt",
      user: { id: "csh-01", name: "cashier_1", role: "CASHIER" },
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} />
      </QueryClientProvider>
    );

    expect(screen.queryByRole("link", { name: /^Menu$/i })).toBeNull();
    fireEvent.keyDown(window, { key: "m", altKey: true });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("supports Alt+B/Alt+1 (Billing), Alt+D/Alt+2 (Dashboard), Alt+3 (Menu), and Alt+S (toggle sidebar)", () => {
    mockNavigate.mockReset();
    const onToggleCollapse = vi.fn();

    useAuthStore.setState({
      accessToken: "mgr-jwt",
      user: { id: "mgr-01", name: "pos_manager_1", role: "MANAGER" },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={false} onToggleCollapse={onToggleCollapse} />
      </QueryClientProvider>
    );

    expect(screen.getByRole("link", { name: /^Billing$/i }).getAttribute("title")).toBe("Billing (Alt+B)");
    expect(screen.getByRole("link", { name: /^Billing$/i }).getAttribute("data-include-search")).toBe("false");
    expect(screen.getByRole("link", { name: /^Dashboard$/i }).getAttribute("title")).toBe("Dashboard (Alt+D)");
    expect(screen.getByRole("link", { name: /^Dashboard$/i }).getAttribute("data-include-search")).toBe("false");
    expect(screen.getByRole("link", { name: /^Menu$/i }).getAttribute("data-include-search")).toBe("false");

    fireEvent.keyDown(window, { key: "b", altKey: true });
    fireEvent.keyDown(window, { key: "1", altKey: true });
    fireEvent.keyDown(window, { key: "d", altKey: true });
    fireEvent.keyDown(window, { key: "2", altKey: true });
    fireEvent.keyDown(window, { key: "3", altKey: true });
    fireEvent.keyDown(window, { key: "s", altKey: true });

    expect(mockNavigate).toHaveBeenNthCalledWith(1, { to: "/pos/billing" });
    expect(mockNavigate).toHaveBeenNthCalledWith(2, { to: "/pos/billing" });
    expect(mockNavigate).toHaveBeenNthCalledWith(3, { to: "/pos/dashboard" });
    expect(mockNavigate).toHaveBeenNthCalledWith(4, { to: "/pos/dashboard" });
    expect(mockNavigate).toHaveBeenNthCalledWith(5, { to: "/pos/menu" });
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);
  });
});

// src/components/SideBar/PosSidebar.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
  Link: ({
    children,
    className,
    to,
    ...rest
  }: {
    children: ReactNode;
    className?: string;
    to?: string;
    [key: string]: unknown;
  }) => (
    <a href={to ?? "#"} className={className} {...rest}>
      {children}
    </a>
  ),
}));

import { PosSidebar } from "./PosSidebar";
import { useAuthStore } from "../../lib/authStore";

describe("PosSidebar manager identity badge", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.getState().clearAuth();
  });

  const renderSidebar = (collapsed = false) =>
    render(
      <QueryClientProvider client={queryClient}>
        <PosSidebar collapsed={collapsed} />
      </QueryClientProvider>,
    );

  it("renders live authenticated manager initials, name, and role in sidebar footer", () => {
    useAuthStore.setState({
      user: { id: "u-101", name: "S. Sharma", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

    renderSidebar();

    const badge = screen.getByTestId("manager-identity-badge");
    expect(badge).toBeDefined();
    expect(badge.getAttribute("aria-label")).toBe("Logged in as S. Sharma");
    expect(badge.textContent).toContain("SS");
    expect(badge.textContent).toContain("S. Sharma");
    expect(badge.textContent).toContain("MANAGER");
  });

  it("does not render manager identity badge when unauthenticated", () => {
    renderSidebar();
    expect(screen.queryByTestId("manager-identity-badge")).toBeNull();
  });

  it("hides Billing, Dashboard, and Menu nav items for COOK and exposes Kitchen (/kitchen)", () => {
    mockNavigate.mockReset();
    useAuthStore.setState({
      user: { id: "u-cook-1", name: "Chef Ravi", role: "COOK" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.cook.token",
    });

    renderSidebar();

    expect(screen.queryByRole("link", { name: /^Billing$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Dashboard$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Menu$/i })).toBeNull();

    const kitchenLink = screen.getByRole("link", { name: /^Kitchen$/i });
    expect(kitchenLink.getAttribute("href")).toBe("/kitchen");

    fireEvent.keyDown(window, { key: "b", altKey: true });
    fireEvent.keyDown(window, { key: "d", altKey: true });
    fireEvent.keyDown(window, { key: "m", altKey: true });
    expect(mockNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "4", altKey: true });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/kitchen" });
  });

  it("shows Kitchen (/kitchen) alongside Billing, Dashboard, and Menu for MANAGER", () => {
    useAuthStore.setState({
      user: { id: "u-mgr-1", name: "S. Sharma", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.mgr.token",
    });

    renderSidebar();

    expect(screen.getByRole("link", { name: /^Billing$/i }).getAttribute("href")).toBe("/pos/billing");
    expect(screen.getByRole("link", { name: /^Dashboard$/i }).getAttribute("href")).toBe("/pos/dashboard");
    expect(screen.getByRole("link", { name: /^Menu$/i }).getAttribute("href")).toBe("/pos/menu");
    expect(screen.getByRole("link", { name: /^Kitchen$/i }).getAttribute("href")).toBe("/kitchen");
    expect(screen.getByRole("link", { name: /^Tables$/i }).getAttribute("href")).toBe("/pos/tables");
<<<<<<< Updated upstream
    expect(screen.queryByRole("link", { name: /^Waiter Floor$/i })).toBeNull();
  });

  it("shows Tables for CASHIER and keeps Waiter Floor outside manager sidebar", () => {
=======
    expect(screen.getByRole("link", { name: /^Waiter Floor$/i }).getAttribute("href")).toBe("/waiter");
  });

  it("shows Tables for CASHIER and Waiter Floor only for MANAGER", () => {
>>>>>>> Stashed changes
    useAuthStore.setState({
      user: { id: "u-cashier-1", name: "Cashier", role: "ROLE_CASHIER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.cashier.token",
    });

    const { rerender } = renderSidebar();
    expect(screen.getByRole("link", { name: /^Tables$/i }).getAttribute("href")).toBe("/pos/tables");
    expect(screen.queryByRole("link", { name: /^Waiter Floor$/i })).toBeNull();

    useAuthStore.setState({
      user: { id: "u-mgr-1", name: "Manager", role: "ROLE_MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.manager.token",
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <PosSidebar />
      </QueryClientProvider>,
    );
<<<<<<< Updated upstream
    expect(screen.queryByRole("link", { name: /^Waiter Floor$/i })).toBeNull();
=======
    expect(screen.getByRole("link", { name: /^Waiter Floor$/i })).toBeDefined();
>>>>>>> Stashed changes
  });

  it("keeps waiter navigation limited to the waiter shell and logout", () => {
    useAuthStore.setState({
      user: { id: "u-waiter-1", name: "Waiter", role: "ROLE_WAITER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.waiter.token",
    });

    renderSidebar();

    expect(screen.queryByRole("link", { name: /^Billing$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Dashboard$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Menu$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Tables$/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Kitchen$/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^Logout$/i })).toBeDefined();
  });
});

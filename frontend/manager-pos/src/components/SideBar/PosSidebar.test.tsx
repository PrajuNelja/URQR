// src/components/SideBar/PosSidebar.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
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
});

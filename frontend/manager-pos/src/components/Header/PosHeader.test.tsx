// src/components/Header/PosHeader.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PosHeader } from "./PosHeader";
import { useAuthStore } from "../../lib/authStore";
import { apiClient } from "../../lib/apiClient";
import { createRef } from "react";

describe("Day 7 Task 5: PosHeader dynamic hotel name and manager identity", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.getState().clearAuth();
  });

  const renderHeader = (onMenuClick = vi.fn()) => {
    const searchRef = createRef<HTMLInputElement>();
    return render(
      <QueryClientProvider client={queryClient}>
        <PosHeader
          searchText=""
          onSearchChange={vi.fn()}
          searchInputRef={searchRef}
          onMenuClick={onMenuClick}
          menuOpen={false}
          isKeyboardOpen={false}
          onToggleKeyboard={vi.fn()}
          onClearSearch={vi.fn()}
        />
      </QueryClientProvider>
    );
  };

  it("renders live authenticated manager name and role badge", () => {
    useAuthStore.setState({
      user: { id: "u-101", name: "pos_manager_1", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

    renderHeader();

    const badge = screen.getByTestId("manager-identity-badge");
    expect(badge).toBeDefined();
    expect(badge.textContent).toContain("pos_manager_1");
    expect(badge.textContent).toContain("MANAGER");
  });

  it("fetches and displays dynamic hotel name from /api/v1/hotel", async () => {
    useAuthStore.setState({
      user: { id: "u-101", name: "pos_manager_1", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

    vi.spyOn(apiClient, "get").mockResolvedValueOnce({
      data: {
        id: "hotel-uuid-1",
        name: "Emerald Bay Resort & Spa",
      },
    });

    renderHeader();

    await waitFor(() => {
      expect(screen.getAllByText(/Emerald Bay Resort & Spa/i).length).toBeGreaterThan(0);
    });
  });

  it("triggers onMenuClick when navigation toggle button is pressed", () => {
    const handleMenuClick = vi.fn();
    renderHeader(handleMenuClick);

    const toggleBtn = screen.getByRole("button", { name: /Toggle navigation/i });
    fireEvent.click(toggleBtn);

    expect(handleMenuClick).toHaveBeenCalledTimes(1);
  });

  it("displays accurate page title for /pos/menu alongside /pos/billing and /pos/dashboard", () => {
    const searchRef = createRef<HTMLInputElement>();
    const baseProps = {
      searchText: "",
      onSearchChange: vi.fn(),
      searchInputRef: searchRef,
      onMenuClick: vi.fn(),
      menuOpen: false,
      isKeyboardOpen: false,
      onToggleKeyboard: vi.fn(),
      onClearSearch: vi.fn(),
    };

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PosHeader {...baseProps} pathname="/pos/menu" />
      </QueryClientProvider>
    );
    expect(screen.getByText("Menu Management")).toBeDefined();

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosHeader {...baseProps} pathname="/pos/billing" />
      </QueryClientProvider>
    );
    expect(screen.getByText("Billing")).toBeDefined();

    rerender(
      <QueryClientProvider client={queryClient}>
        <PosHeader {...baseProps} pathname="/pos/dashboard" />
      </QueryClientProvider>
    );
    expect(screen.getByText("Dashboard")).toBeDefined();
  });
});

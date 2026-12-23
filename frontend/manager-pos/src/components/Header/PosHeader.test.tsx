// src/components/Header/PosHeader.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRef } from "react";

const mockNavigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

import { PosHeader } from "./PosHeader";
import { useAuthStore } from "../../lib/authStore";
import { apiClient } from "../../lib/apiClient";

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

  it("does not render manager identity badge in PosHeader (moved to PosSidebar)", () => {
    useAuthStore.setState({
      user: { id: "u-101", name: "pos_manager_1", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

    renderHeader();

    expect(screen.queryByTestId("manager-identity-badge")).toBeNull();
  });

  it("fetches and displays dynamic hotel name from /api/v1/hotel", async () => {
    useAuthStore.setState({
      user: { id: "u-101", name: "pos_manager_1", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url.includes("/messages")) {
        return { data: { content: [], unreadCount: 0 } };
      }
      return {
        data: {
          id: "hotel-uuid-1",
          name: "Emerald Bay Resort & Spa",
        },
      };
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

  it("omits the Reprint (F9) pill from PosHeader while keeping F9 callback compatibility and exposes Messages icon for managers", () => {
    const searchRef = createRef<HTMLInputElement>();
    const onReprint = vi.fn();
    mockNavigate.mockReset();
    useAuthStore.setState({
      user: { id: "u-101", name: "pos_manager_1", role: "MANAGER" },
      tenantId: "hotel-uuid-1",
      accessToken: "mock.token",
    });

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

    render(
      <QueryClientProvider client={queryClient}>
        <PosHeader
          {...baseProps}
          pathname="/pos/billing"
          onReprintLastReceipt={onReprint}
          canReprintLastReceipt={true}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId("pos-reprint-f9-pill")).toBeNull();
    const messagesBtn = screen.getByTestId("pos-header-messages-btn");
    expect(messagesBtn).toBeDefined();
    fireEvent.click(messagesBtn);
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/pos/messages" });
  });

  it("formats the header date pill cleanly as DD MMM YYYY without extra horizontal padding", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    vi.setSystemTime(new Date(2026, 11, 22, 11, 13, 0));

    try {
      const searchRef = createRef<HTMLInputElement>();
      const { container } = render(
        <QueryClientProvider client={queryClient}>
          <PosHeader
            pathname="/pos/billing"
            searchText=""
            onSearchChange={vi.fn()}
            searchInputRef={searchRef}
            onMenuClick={vi.fn()}
            menuOpen={false}
            isKeyboardOpen={false}
            onToggleKeyboard={vi.fn()}
            onClearSearch={vi.fn()}
          />
        </QueryClientProvider>,
      );

      const datePill = container.querySelector("time.urqr-date-pill");
      expect(datePill?.textContent).toBe("22 Dec 2026");
    } finally {
      vi.useRealTimers();
    }
  });
});

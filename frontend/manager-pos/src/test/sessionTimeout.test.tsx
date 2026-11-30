// src/test/sessionTimeout.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import App from "../App";
import { useAuthStore } from "../lib/authStore";
import { useCartStore } from "../lib/cartStore";

// Mock router to avoid full TanStack Router navigation complexities in this unit test
vi.mock("../AppRouter", () => ({
  default: () => <div data-testid="mock-router">Router Content</div>,
}));

describe("Day 7 Task 4: SessionTimeoutModal on real refresh token expiry", () => {
  beforeEach(() => {
    useAuthStore.getState().clearAuth();
    useCartStore.setState({ items: [], heldCarts: [] });
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearAuth();
    useCartStore.setState({ items: [], heldCarts: [] });
    localStorage.clear();
  });

  it("prompts SessionTimeoutModal when refresh token expires and clears cart and session on logout without leaks", async () => {
    // 1. Setup authenticated session with existing cart & held cart items
    useAuthStore.setState({
      accessToken: "mock.jwt.token",
      refreshToken: "mock.refresh.token",
      tenantId: "hotel-1",
      user: { id: "u1", name: "Manager One", role: "MANAGER" },
    });

    useCartStore.setState({
      items: [
        {
          productId: "prod-99",
          productName: "Paneer Tikka",
          quantity: 2,
          unitPricePaise: 25000,
          taxRateBps: 500,
          taxable: true,
        },
      ],
      heldCarts: [
        {
          id: "held-cart-1",
          heldAt: new Date().toISOString(),
          items: [],
          tableNumber: "T-04",
        },
      ],
    });

    expect(useCartStore.getState().items.length).toBe(1);
    expect(useCartStore.getState().heldCarts.length).toBe(1);

    render(<App />);

    // 2. Dispatch the real session expiration event (fired by apiClient when refresh token expires)
    window.dispatchEvent(new CustomEvent("urqr:session-expired"));

    // 3. Modal opens with countdown warning
    await waitFor(() => {
      expect(screen.getByText(/Session Expiring Soon/i)).toBeDefined();
    });
    expect(screen.getByText(/Log Out Now/i)).toBeDefined();
    expect(screen.getByText(/Extend Session/i)).toBeDefined();

    // 4. Click 'Log Out Now'
    const logoutBtn = screen.getByRole("button", { name: /Log Out Now/i });
    fireEvent.click(logoutBtn);

    // 5. Verify no stale cart or session leaks
    await waitFor(() => {
      expect(useCartStore.getState().items).toEqual([]);
      expect(useCartStore.getState().heldCarts).toEqual([]);
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().refreshToken).toBeNull();
      expect(useAuthStore.getState().user).toBeNull();
    });
  });
});

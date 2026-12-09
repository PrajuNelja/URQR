// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { AppRouter } from "../AppRouter";
import {
  createPublicOrder,
  resetMockCustomerStore,
  setMockApiModeForTests,
} from "../lib/customerApi";
import { createCustomerQueryClient } from "../lib/queryClient";
import { createCustomerMemoryRouter } from "../lib/router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
  setMockApiModeForTests(null);
});

function renderWithQuery(initialEntries: string[]) {
  const queryClient = createCustomerQueryClient();
  const router = createCustomerMemoryRouter(initialEntries);
  return render(
    <QueryClientProvider client={queryClient}>
      <AppRouter router={router} />
    </QueryClientProvider>,
  );
}

describe("customer-web AppRouter (Track B2 Pages)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetMockCustomerStore();
    setMockApiModeForTests(true);
    useSessionStore.getState().clearSession();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("loads /h/:hotelCode/t/:tableCode CustomerMenuPage and syncs session + cart", async () => {
    renderWithQuery(["/h/GRANDHORIZON/t/T04?qr_token=tok-t04"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
    });

    expect(useSessionStore.getState().hotelCode).toBe("GRANDHORIZON");
    expect(useSessionStore.getState().tableCode).toBe("T04");
    expect(useSessionStore.getState().qrToken).toBe("tok-t04");
    expect(useCartStore.getState().tableKey).toBe("GRANDHORIZON:T04");
  });

  it("redirects invalid QR parameters and unknown routes to InvalidQrPage", async () => {
    renderWithQuery(["/h/x/t/T04"]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });

    cleanup();
    renderWithQuery(["/does-not-exist"]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });
  });

  it("guards /cart when no active table session exists and renders CartPage when active", async () => {
    renderWithQuery(["/cart"]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });

    cleanup();
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
    });

    renderWithQuery(["/cart"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-cart-page")).toBeInTheDocument();
    });
    expect(screen.getByTestId("empty-cart-state")).toBeInTheDocument();
  });

  it("supports /order/:orderId with query token and renders OrderTrackingPage", async () => {
    renderWithQuery(["/order/ORD-PUB-1"]);

    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });

    cleanup();
    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    renderWithQuery([
      `/order/${created.orderId}?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-page")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(
        screen.getByText(`Order #${created.orderNumber}`),
      ).toBeInTheDocument();
    });
  });
});

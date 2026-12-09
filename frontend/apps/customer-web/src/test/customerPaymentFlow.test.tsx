// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

describe("customer-web Stitch Screens 1, 5, 6, 7", () => {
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

  it("WelcomePage saves guest name to sessionStore and navigates to Menu", async () => {
    renderWithQuery(["/h/GRANDHORIZON/t/T04/welcome?qr_token=tok-t04"]);

    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText("Enter your name (optional)");
    fireEvent.change(input, { target: { value: "Nayana" } });
    fireEvent.click(screen.getByTestId("welcome-continue-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });
    expect(useSessionStore.getState().customerName).toBe("Nayana");
  });

  it("PaymentPage -> PaymentConfirmedPage -> ReceiptPage full checkout UI flow", async () => {
    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      hotelName: "Grand Horizon",
      tableLabel: "Table 04",
    });

    const created = await createPublicOrder("GRANDHORIZON", "T04", {
      items: [{ menuItemId: "MENUGRA0001", quantity: 1 }],
    });

    renderWithQuery([
      `/order/${created.orderId}/payment?token=${created.trackingToken}`,
    ]);

    await waitFor(() => {
      expect(screen.getByText("Bill & Tax Breakdown")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("payment-option-UPI"));
    fireEvent.click(screen.getByTestId("confirm-payment-btn"));

    await waitFor(() => {
      expect(screen.getByText("Payment Confirmed!")).toBeInTheDocument();
    });
    expect(useSessionStore.getState().selectedPaymentMethod).toBe("UPI");

    fireEvent.click(screen.getByRole("radio", { name: "5 star" }));
    expect(screen.getByText(/Rated 5\/5/)).toBeInTheDocument();
    expect(useSessionStore.getState().rating).toBe(5);

    fireEvent.click(screen.getByTestId("view-receipt-btn"));

    await waitFor(() => {
      expect(
        screen.getByText("GOOD FOOD. GREAT MEMORIES."),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Download/i }));
    expect(screen.getByText("Receipt saved to device")).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { AppRouter } from "../AppRouter";
import { createCustomerMemoryRouter } from "../lib/router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
});

describe("customer-web AppRouter", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useSessionStore.getState().clearSession();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("loads /h/:hotelCode/t/:tableCode and syncs session + cart table context", async () => {
    const router = createCustomerMemoryRouter(["/h/GRANDHORIZON/t/T04"]);
    render(<AppRouter router={router} />);

    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-route")).toBeInTheDocument();
    });

    expect(screen.getByText(/GRANDHORIZON · T04/)).toBeInTheDocument();
    expect(useSessionStore.getState().hotelCode).toBe("GRANDHORIZON");
    expect(useSessionStore.getState().tableCode).toBe("T04");
    expect(useCartStore.getState().tableKey).toBe("GRANDHORIZON:T04");
  });

  it("redirects invalid QR parameters and unknown routes to /invalid-qr", async () => {
    const badQrRouter = createCustomerMemoryRouter(["/h/x/t/T04"]);
    render(<AppRouter router={badQrRouter} />);

    await waitFor(() => {
      expect(
        screen.getByTestId("customer-invalid-qr-route"),
      ).toBeInTheDocument();
    });

    const unknownRouter = createCustomerMemoryRouter(["/does-not-exist"]);
    render(<AppRouter router={unknownRouter} />);

    await waitFor(() => {
      expect(
        screen.getAllByTestId("customer-invalid-qr-route").length,
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it("guards /cart when no active table session exists and allows when active", async () => {
    const unseededRouter = createCustomerMemoryRouter(["/cart"]);
    render(<AppRouter router={unseededRouter} />);

    await waitFor(() => {
      expect(
        screen.getByTestId("customer-invalid-qr-route"),
      ).toBeInTheDocument();
    });

    useSessionStore.getState().setTableSession({
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
    });

    const seededRouter = createCustomerMemoryRouter(["/cart"]);
    render(<AppRouter router={seededRouter} />);

    await waitFor(() => {
      expect(screen.getByTestId("customer-cart-route")).toBeInTheDocument();
    });
  });

  it("supports /order/:orderId with query token or stored session token", async () => {
    const missingTokenRouter = createCustomerMemoryRouter(["/order/ORD-PUB-1"]);
    render(<AppRouter router={missingTokenRouter} />);

    await waitFor(() => {
      expect(
        screen.getByTestId("customer-invalid-qr-route"),
      ).toBeInTheDocument();
    });

    const queryTokenRouter = createCustomerMemoryRouter([
      "/order/ORD-PUB-1?token=trk_123",
    ]);
    render(<AppRouter router={queryTokenRouter} />);

    await waitFor(() => {
      expect(screen.getByTestId("customer-order-route")).toBeInTheDocument();
    });
    expect(screen.getByText("Order ORD-PUB-1")).toBeInTheDocument();
    expect(screen.getByText("Tracking session active.")).toBeInTheDocument();
  });
});

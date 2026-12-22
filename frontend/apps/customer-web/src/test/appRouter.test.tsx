// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppRouter } from "../AppRouter";
import * as customerApi from "../lib/customerApi";
import {
  createPublicOrder,
  resetMockCustomerStore,
  setMockApiModeForTests,
  setMockServiceRequestStatusForTests,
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

  it("loads /h/:hotelCode/t/:tableCode/welcome with UUID hotelCode and qr_token", async () => {
    renderWithQuery([
      "/h/a0000000-0000-0000-0000-000000000001/t/T01/welcome?qr_token=8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb",
    ]);

    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });
    expect(useSessionStore.getState().hotelCode).toBe(
      "a0000000-0000-0000-0000-000000000001",
    );
    expect(useSessionStore.getState().tableCode).toBe("T01");
  });

  it("redirects /order/:chairCode?t=... to the Chair Welcome screen with Chair label", async () => {
    renderWithQuery(["/order/GRHA1?t=tok-chair-grha1"]);

    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Chair GRHA1")).toBeInTheDocument();
    expect(useSessionStore.getState().chairCode).toBe("GRHA1");
    expect(useSessionStore.getState().qrToken).toBe("tok-chair-grha1");
  });

  it("renders chair-specific labels (no Table wording) on /c/:chairCode/assistance", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRAA1",
      qrToken: "tok-chair-1",
    });
    renderWithQuery(["/c/GRAA1/assistance?t=tok-chair-1"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-assistance-page")).toBeInTheDocument();
    });
    expect(screen.getByText("Chair GRAA1")).toBeInTheDocument();
    expect(screen.getByText("Chair Cleaning")).toBeInTheDocument();
    expect(screen.getByText("Call waiter to chair")).toBeInTheDocument();
    expect(screen.queryByText("Table Cleaning")).not.toBeInTheDocument();

    const createSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");
    fireEvent.click(screen.getByRole("button", { name: "Drinking Water" }));
    fireEvent.click(screen.getByRole("button", { name: "Call waiter to chair" }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Waiter notified · Send another" })).toBeInTheDocument();
    });
    expect(screen.queryByText("Your request was sent to the waiter.")).not.toBeInTheDocument();
    expect(screen.queryByTestId("assistance-attended-status")).not.toBeInTheDocument();

    const createdResp = await createSpy.mock.results[0].value;
    setMockServiceRequestStatusForTests(createdResp.id, "ATTENDED");

    await waitFor(
      () => {
        expect(screen.getByTestId("assistance-attended-status")).toHaveTextContent(
          "Your request has been attended.",
        );
      },
      { timeout: 4000 },
    );
    createSpy.mockRestore();
  });

  it("persists multiple requests across refresh with live Attended/Sent badges until chair vacate", async () => {
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA2",
      qrToken: "tok-chair-2",
    });

    const createSpy = vi.spyOn(customerApi, "createCustomerServiceRequest");
    const { unmount } = renderWithQuery(["/c/GRHA2/assistance?t=tok-chair-2"]);

    await waitFor(() => {
      expect(screen.getByTestId("customer-assistance-page")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Drinking Water" }));
    fireEvent.click(screen.getByRole("button", { name: "Call waiter to chair" }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    const waterReq = await createSpy.mock.results[0].value;

    fireEvent.change(screen.getByLabelText(/Custom message to captain/i), {
      target: { value: "Hot coffee" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Call waiter to chair" }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    const coffeeReq = await createSpy.mock.results[1].value;

    expect(screen.getByTestId(`assistance-request-status-${waterReq.id}`)).toHaveTextContent("Sent");
    expect(screen.getByTestId(`assistance-request-status-${coffeeReq.id}`)).toHaveTextContent("Sent");

    // Waiter attends Drinking Water only -> badge switches to Attended while Hot coffee stays Sent
    setMockServiceRequestStatusForTests(waterReq.id, "ATTENDED");
    await waitFor(
      () => {
        expect(screen.getByTestId(`assistance-request-status-${waterReq.id}`)).toHaveTextContent("Attended");
      },
      { timeout: 4500 },
    );
    expect(screen.getByTestId(`assistance-request-status-${coffeeReq.id}`)).toHaveTextContent("Sent");

    // Page refresh (remount) reloads persisted backend session list with both states intact
    unmount();
    renderWithQuery(["/c/GRHA2/assistance?t=tok-chair-2"]);
    await waitFor(() => {
      expect(screen.getByTestId(`assistance-request-status-${waterReq.id}`)).toHaveTextContent("Attended");
      expect(screen.getByTestId(`assistance-request-status-${coffeeReq.id}`)).toHaveTextContent("Sent");
    });

    // Chair vacated -> new visit starts empty
    customerApi.clearMockServiceRequestsForSeatForTests("CHAIR", "GRHA2");
    createSpy.mockRestore();
  });

  it("activates /order/GRHA4?t=... across lowercase, extra query params, qr_token alias, same-session revisit, and cross-chair isolation", async () => {
    const token = "suR9zpVjYZtu_61e_Pd4OZLnyfzFPfFuUizS6_uqSa0";

    // 1. Exact chair QR link -> Welcome -> Continue -> Menu
    renderWithQuery([`/order/grha4?t=${token}&utm_source=qr`]);
    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Chair GRHA4")).toBeInTheDocument();
    expect(useSessionStore.getState().chairCode).toBe("GRHA4");
    expect(useSessionStore.getState().qrToken).toBe(token);

    fireEvent.click(screen.getByTestId("welcome-continue-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("customer-menu-page")).toBeInTheDocument();
    });
    expect(screen.getByText("Chair GRHA4")).toBeInTheDocument();
    cleanup();

    // 2. Revisit /order/GRHA4 without ?t= during active GRHA4 session recovers cleanly
    renderWithQuery(["/order/GRHA4"]);
    await waitFor(() => {
      expect(screen.getByText(/Welcome to/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Chair GRHA4")).toBeInTheDocument();
    cleanup();

    // 3. Visiting a different chair /c/GRHA5 without ?t= redirects to /invalid-qr instead of reusing GRHA4's token
    renderWithQuery(["/c/GRHA5"]);
    await waitFor(() => {
      expect(screen.getByTestId("invalid-qr-page")).toBeInTheDocument();
    });
    cleanup();

    // 4. ?qr_token= alias also activates /order/GRHA4
    renderWithQuery([`/order/GRHA4?qr_token=${token}`]);
    await waitFor(() => {
      expect(screen.getByText("Chair GRHA4")).toBeInTheDocument();
    });
  });

  it("shows ChairOccupiedDialog immediately when chair menu returns vacatePending=true", async () => {
    const token = "suR9zpVjYZtu_61e_Pd4OZLnyfzFPfFuUizS6_uqSa0";
    vi.spyOn(customerApi, "fetchPublicMenu").mockResolvedValueOnce({
      hotelName: "Grand Horizon",
      hotelCode: "CHAIR",
      tableCode: "GRHA4",
      tableLabel: "Chair GRHA4",
      categories: [],
      items: [],
      vacatePending: true,
    });

    renderWithQuery([`/order/GRHA4?t=${token}`]);
    const dialog = await screen.findByTestId("customer-chair-occupied-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Chair GRHA4");
  });
});

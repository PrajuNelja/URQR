// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRouter } from "../AppRouter";
import * as customerApi from "../lib/customerApi";
import { createCustomerQueryClient } from "../lib/queryClient";
import { createCustomerMemoryRouter } from "../lib/router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  customerApi.setMockApiModeForTests(null);
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
});

function renderMenuRoute(hotelCode = "GRANDHORIZON", tableCode = "T04") {
  const queryClient = createCustomerQueryClient();
  queryClient.setDefaultOptions({
    queries: { retry: false },
  });
  const router = createCustomerMemoryRouter([`/h/${hotelCode}/t/${tableCode}`]);
  return render(
    <QueryClientProvider client={queryClient}>
      <AppRouter router={router} />
    </QueryClientProvider>,
  );
}

describe("CustomerMenuPage, MobileShell, StickyCartBar & ItemDetailSheet", () => {
  beforeEach(() => {
    window.localStorage.clear();
    customerApi.resetMockCustomerStore();
    customerApi.setMockApiModeForTests(true);
    useSessionStore.getState().clearSession();
    useCartStore.setState({
      tableKey: null,
      items: [],
      customerName: "",
      customerPhone: "",
    });
  });

  it("renders MobileShell within 360px, loads menu, and keeps sold-out items disabled", async () => {
    renderMenuRoute();

    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
    });

    const shell = screen.getByTestId("customer-menu-page");
    expect(shell.className).toContain("max-w-[var(--urqr-shell-max-width)]");
    expect(shell.className).toContain("overflow-x-hidden");

    expect(screen.getByText("Grand Horizon Hotel & Restaurant")).toBeInTheDocument();
    expect(screen.getByText("Table 4")).toBeInTheDocument();

    const soldOutBtn = screen.getByRole("button", {
      name: "Fresh Lime Mint Cooler is sold out",
    });
    expect(soldOutBtn).toBeDisabled();
  });

  it("filters by category, veg toggle, and search with empty state reset", async () => {
    renderMenuRoute();

    await waitFor(() => {
      expect(screen.getByText("Malabar Chicken Biryani")).toBeInTheDocument();
    });

    // Veg filter hides non-veg Malabar Chicken Biryani
    fireEvent.click(screen.getByRole("button", { name: "Food filter" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Veg" }));
    expect(
      screen.queryByText("Malabar Chicken Biryani"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Crispy Paneer 65")).toBeInTheDocument();

    // Category tab filter
    fireEvent.click(screen.getByRole("tab", { name: "Starters" }));
    expect(screen.getByText("Crispy Paneer 65")).toBeInTheDocument();
    expect(
      screen.queryByText("Ghee Roast Masala Dosa"),
    ).not.toBeInTheDocument();

    // Search miss renders EmptyState with Reset Filters button
    const searchInput = screen.getByRole("searchbox", { name: "Search dishes" });
    fireEvent.change(searchInput, { target: { value: "NonExistentDish" } });

    expect(screen.getByTestId("empty-state")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset Filters" }));

    expect(screen.getByText("Malabar Chicken Biryani")).toBeInTheDocument();
  });

  it("opens ItemDetailSheet from Add and adds customized items to StickyCartBar", async () => {
    renderMenuRoute();

    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
    });

    expect(screen.queryByTestId("sticky-cart-bar")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Add Ghee Roast Masala Dosa" }),
    );
    expect(screen.getByTestId("item-detail-sheet")).toBeVisible();
    fireEvent.click(screen.getByLabelText("Extra Ghee"));
    fireEvent.click(screen.getByRole("button", { name: /^Add\s*₹/i }));

    await waitFor(() => {
      expect(useCartStore.getState().items).toHaveLength(1);
    });
    expect(useCartStore.getState().items[0].addons).toEqual(["Extra Ghee"]);
    expect(screen.getByTestId("sticky-cart-bar")).toBeInTheDocument();
    expect(screen.getByText("1 item")).toBeInTheDocument();

    // Open ItemDetailSheet by clicking item name
    fireEvent.click(screen.getByText("Crispy Paneer 65"));
    const sheet = screen.getByTestId("item-detail-sheet");
    expect(sheet).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Increase sheet quantity" }));
    expect(screen.getByTestId("sheet-quantity-value")).toHaveTextContent("2");
    fireEvent.click(screen.getByLabelText("Less Spicy"));
    fireEvent.click(screen.getByRole("button", { name: "Increase Less Spicy" }));
    fireEvent.change(
      screen.getByLabelText("Cooking Instructions (Optional)"),
      { target: { value: "Serve hot" } },
    );

    fireEvent.click(screen.getByRole("button", { name: /^Add\s*₹/i }));

    await waitFor(() => {
      expect(useCartStore.getState().items).toHaveLength(2);
    });
    expect(screen.getByText("3 items")).toBeInTheDocument();
  });

  it("supports per-addon stepper on ItemDetailSheet (5 Biryanis with 4 Sherva splits cleanly)", async () => {
    vi.spyOn(customerApi, "fetchPublicMenu").mockResolvedValueOnce({
      hotelCode: "GRANDHORIZON",
      hotelName: "Grand Horizon Hotel & Restaurant",
      tableCode: "T04",
      tableLabel: "Table 4",
      categories: [{ id: "cat-mains", name: "Mains", sortOrder: 1 }],
      items: [
        {
          id: "MENU-BIRYANI",
          categoryId: "cat-mains",
          name: "Biryani",
          description: "Signature dum biryani",
          pricePaise: 20000,
          cgstRate: 2.5,
          sgstRate: 2.5,
          veg: false,
          available: true,
          addons: [
            {
              id: "addon-sherva",
              name: "Sherva",
              priceDeltaPaise: 3000,
              available: true,
              sortOrder: 1,
            },
          ],
        },
      ],
    });

    renderMenuRoute();
    await screen.findByText("Biryani");

    fireEvent.click(screen.getByRole("button", { name: "Add Biryani" }));
    expect(screen.getByTestId("item-detail-sheet")).toBeVisible();

    const incItemBtn = screen.getByRole("button", { name: "Increase sheet quantity" });
    fireEvent.click(screen.getByLabelText("Sherva"));
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(incItemBtn);
    }
    expect(screen.getByTestId("sheet-quantity-value")).toHaveTextContent("5");
    const incShervaBtn = screen.getByRole("button", { name: "Increase Sherva" });
    expect(incShervaBtn).toBeEnabled();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(incShervaBtn);
    }

    fireEvent.click(screen.getByRole("button", { name: /^Add\s*₹1,120/i }));

    await waitFor(() => {
      expect(useCartStore.getState().items).toHaveLength(2);
    });
    const cartItems = useCartStore.getState().items;
    expect(cartItems[0]).toMatchObject({ quantity: 4, addons: ["Sherva"], unitPricePaise: 23000 });
    expect(cartItems[1]).toMatchObject({ quantity: 1, unitPricePaise: 20000 });
    expect(cartItems[1].addons).toBeUndefined();

    // No extra Add-ons button; tapping + on card stepper opens sheet with saved 5 qty & Sherva count preserved
    expect(screen.queryByTestId("customer-menu-addons-MENU-BIRYANI")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Increase Biryani" }));
    expect(screen.getByTestId("sheet-quantity-value")).toHaveTextContent("5");
    expect(screen.getByLabelText("Sherva")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Increase Sherva" }));
    fireEvent.click(screen.getByRole("button", { name: /^Update\s*₹1,150/i }));

    await waitFor(() => {
      expect(useCartStore.getState().items).toHaveLength(1);
    });
    expect(useCartStore.getState().items[0]).toMatchObject({
      quantity: 5,
      addons: ["Sherva"],
      unitPricePaise: 23000,
    });
  });

  it("shows offline banner when browser goes offline and error recovery when fetch fails", async () => {
    vi.spyOn(customerApi, "fetchPublicMenu").mockRejectedValueOnce(
      new customerApi.CustomerApiError({
        code: "NETWORK_ERROR",
        message: "Connection lost",
      }),
    );

    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    renderMenuRoute();

    await waitFor(() => {
      expect(screen.getByTestId("offline-banner")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByTestId("error-recovery-state")).toBeInTheDocument();
    });

    // Recover when retried
    act(() => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: true,
      });
      window.dispatchEvent(new Event("online"));
    });

    fireEvent.click(screen.getByRole("button", { name: /Try Again/i }));
    await waitFor(() => {
      expect(screen.getByText("Ghee Roast Masala Dosa")).toBeInTheDocument();
    });
  });
});

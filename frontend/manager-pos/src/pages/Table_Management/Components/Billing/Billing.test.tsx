// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";
import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";
import { apiClient } from "../../../../lib/apiClient";
import { useAuthStore } from "../../../../lib/authStore";
import * as hotelProfileModule from "../../../../lib/useHotelProfile";
import * as useBillingModule from "../../Hooks/useBilling";
import type { Dish, ReceiptData } from "../../Types/billing.types";
import Billing from "./Billing";

const sampleDish: Dish = {
  id: "dish-1",
  name: "Masala Dosa",
  price: 120,
  category: "South Indian",
  description: "Crispy dosa with potato masala",
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function renderBilling(queryClient = createTestQueryClient()) {
  const layoutValue = {
    setPageHeader: vi.fn(),
    sidebarCollapsed: false,
    setSidebarCollapsed: vi.fn(),
  };

  return {
    queryClient,
    layoutValue,
    ...render(
      <QueryClientProvider client={queryClient}>
        <PosLayoutContext.Provider value={layoutValue}>
          <NotificationProvider>
            <Billing />
          </NotificationProvider>
        </PosLayoutContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

function createMockBillingState(overrides: Record<string, unknown> = {}) {
  return {
    activeTab: "all",
    setActiveTab: vi.fn(),
    searchQuery: "",
    setSearchQuery: vi.fn(),
    filteredDishes: [sampleDish],
    dishes: [sampleDish],
    categories: [{ key: "all", label: "All" }],
    isCatalogLoading: false,
    refreshCatalog: vi.fn(),
    cart: { "dish-1": 1 },
    addToCart: vi.fn(),
    updateQuantity: vi.fn(),
    clearCart: vi.fn(),
    heldCarts: [],
    holdCurrentCart: vi.fn(),
    recallCart: vi.fn(),
    deleteHeldCart: vi.fn(),
    totals: {
      items: [{ dish: sampleDish, quantity: 1 }],
      subtotal: 120,
      tax: 6,
      total: 126,
    },
    paymentMethod: "Cash" as const,
    setPaymentMethod: vi.fn(),
    cashCollected: "",
    setCashCollected: vi.fn(),
    change: 0,
    handleCompletePayment: vi.fn(async () => true as const),
    isCheckoutSubmitting: false,
    receipt: null as ReceiptData | null,
    confirmedOrderNumber: null as string | null,
    lastCompletedReceipt: null,
    receiptError: null,
    loadConfirmedReceipt: vi.fn().mockResolvedValue(null),
    isReceiptOpen: false,
    setIsReceiptOpen: vi.fn(),
    selectedAddonIdsByDishId: {},
    setDishAddons: vi.fn(),
    notesByDishId: {},
    setDishNote: vi.fn(),
    ...overrides,
  };
}

describe("Billing Phase 3 Task 2 fixes", () => {
  beforeEach(() => {
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      accessToken: "cashier-jwt",
      user: { id: "u-cashier", name: "Cashier", role: "CASHIER" },
    });
  });

  afterEach(() => {
    cleanup();
    useAuthStore.getState().clearAuth();
    vi.restoreAllMocks();
  });

  it("shows dynamic hotelName from useHotelProfile, passes confirmed receipt orderNumber to PosCheckoutModal, and supports DINE_IN/TAKEAWAY + Table Selector", async () => {
    let currentReceipt: ReceiptData | null = null;
    const handleCompletePayment = vi.fn(async () => {
      currentReceipt = {
        orderId: "ORD-20261209-0042",
        orderNumber: "ORD-20261209-0042",
        date: "09 Dec 2026",
        time: "11:05 AM",
        items: [{ name: "Masala Dosa", price: 120, quantity: 1 }],
        subtotal: 120,
        taxRate: 5,
        tax: 6,
        total: 126,
        paymentMethod: "Cash",
        cashCollected: 150,
        change: 24,
      };
      return true as const;
    });

    const billingState = createMockBillingState({
      handleCompletePayment,
      get receipt() {
        return currentReceipt;
      },
      confirmedOrderNumber: "ORD-20261209-0042",
    });

    vi.spyOn(useBillingModule, "useBilling").mockImplementation(
      () => billingState,
    );

    vi.spyOn(hotelProfileModule, "useHotelProfile").mockReturnValue({
      hotelName: "Royal Orchid Suites",
      hotelUpiId: "orchid@okaxis",
    } as ReturnType<typeof hotelProfileModule.useHotelProfile>);

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/chairs/live") {
        return {
          data: [
            { chairId: "ch-1", chairCode: "URQRA1", active: true, floorState: "FREE" },
            { chairId: "ch-4", chairCode: "URQRA4", active: true, floorState: "FREE" },
            { chairId: "ch-9", chairCode: "URQRA9", active: false, floorState: "FREE" },
          ],
        };
      }
      return { data: [] };
    });

    const { queryClient, layoutValue, rerender } = renderBilling();

    // Wait for /chairs/live dropdown options (active chairs only)
    const chairSelect = (await screen.findByTestId(
      "billing-chair-select",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(chairSelect.options.length).toBe(3); // default + URQRA1 + URQRA4 (URQRA9 inactive filtered out)
    });
    expect(screen.queryByText(/URQRA9/)).toBeNull();

    // Dynamic hotelName appears in Preview receipt instead of hardcoded "GRAND HORIZON"
    fireEvent.click(screen.getByRole("button", { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText("Royal Orchid Suites")).toBeTruthy();
    });
    expect(screen.queryByText("GRAND HORIZON")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close Preview" }));

    // Verify Dine-In mode shows chair selector + Send to Kitchen button
    const selectDineIn = screen.getByTestId(
      "billing-chair-select",
    ) as HTMLSelectElement;
    fireEvent.change(selectDineIn, { target: { value: "URQRA4" } });
    expect(selectDineIn.value).toBe("URQRA4");
    expect(screen.getByRole("button", { name: /Send to Kitchen/i })).toBeTruthy();

    // Toggle Takeaway hides chair selector, complete Cash pre-payment -> passes TAKEAWAY
    fireEvent.click(screen.getByTestId("order-type-takeaway"));
    expect(screen.queryByTestId("billing-chair-select")).toBeNull();

    // Open Proceed to Pay -> modal must NOT show random fake 4-digit #orderId before confirmation
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Pay/i }));
    const modal = screen.getByRole("dialog");
    expect(modal.textContent).toContain("POS Checkout & Tender");
    expect(modal.textContent).not.toMatch(/Order #\d{4}\b/);

    // Complete Cash payment -> passes TAKEAWAY, and Checkout Status displays real backend orderNumber
    const cashInput = screen.getByRole("textbox", { name: /CASH RECEIVED/i });
    fireEvent.change(cashInput, { target: { value: "150" } });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Confirm & Print Receipt/i }),
      );
    });

    expect(handleCompletePayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMode: "Cash",
        payableAmount: 126,
        amountTendered: 150,
      }),
      undefined,
      undefined,
      { orderType: "TAKEAWAY" },
    );

    // Rerender so Billing reads updated getter receipt -> passes ORD-20261209-0042 to PosCheckoutModal
    rerender(
      <QueryClientProvider client={queryClient}>
        <PosLayoutContext.Provider value={layoutValue}>
          <NotificationProvider>
            <Billing />
          </NotificationProvider>
        </PosLayoutContext.Provider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Order #ORD-20261209-0042")).toBeTruthy();
    });
  });

  it("disables VACATE_PENDING and occupied chairs in the Dine-In chair selector", async () => {
    const billingState = createMockBillingState();
    vi.spyOn(useBillingModule, "useBilling").mockImplementation(
      () => billingState,
    );
    vi.spyOn(hotelProfileModule, "useHotelProfile").mockReturnValue({
      hotelName: "Royal Orchid Suites",
      hotelUpiId: "orchid@okaxis",
    } as ReturnType<typeof hotelProfileModule.useHotelProfile>);

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/chairs/live") {
        return {
          data: [
            { chairId: "ch-1", chairCode: "URQRA1", active: true, floorState: "FREE" },
            { chairId: "ch-2", chairCode: "URQRA2", active: true, floorState: "VACATE_PENDING" },
            { chairId: "ch-3", chairCode: "URQRA3", active: true, floorState: "COOKING" },
          ],
        };
      }
      return { data: [] };
    });

    renderBilling();

    const chairSelect = (await screen.findByTestId(
      "billing-chair-select",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(chairSelect.options.length).toBe(4);
    });

    const optionByValue = new Map(
      Array.from(chairSelect.options).map((option) => [option.value, option]),
    );
    expect(optionByValue.get("URQRA1")?.disabled).toBe(false);
    expect(optionByValue.get("URQRA2")?.disabled).toBe(true);
    expect(optionByValue.get("URQRA2")?.textContent).toContain("Occupied");
    expect(optionByValue.get("URQRA3")?.disabled).toBe(true);
    expect(optionByValue.get("URQRA3")?.textContent).toContain("Occupied");
  });
});

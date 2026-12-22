// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "../components/Notification/NotificationProvider";

const catalogStorageMocks = vi.hoisted(() => ({
  clearCatalog: vi.fn().mockResolvedValue(undefined),
  saveCatalog: vi.fn().mockResolvedValue(undefined),
  getCatalog: vi.fn().mockResolvedValue(null),
}));

vi.mock("../lib/indexedDB/catalogStorage", () => catalogStorageMocks);

vi.mock("../pages/Table_Management/Components/ManagerLogin", () => ({
  default: () => <div data-testid="login-page">Login Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Billing/Billing", () => ({
  default: () => <div data-testid="billing-page">Billing Page</div>,
}));

vi.mock("../pages/Table_Management/Components/Dashboard/Dashboard", () => ({
  default: () => <div data-testid="dashboard-page">Dashboard Page</div>,
}));

vi.mock("../components/Showcase/Showcase", () => ({
  default: () => <div data-testid="showcase-page">Showcase Page</div>,
}));

vi.mock("../components/Layout/PosLayout", () => ({
  default: () => (
    <div data-testid="pos-layout">
      <Outlet />
    </div>
  ),
}));

async function renderAppAt(
  path: string,
  authState?: {
    accessToken: string | null;
    tenantId: string | null;
    user: { id: string; name: string; role: string } | null;
  },
) {
  vi.resetModules();
  window.history.pushState({}, "", path);
  const { useAuthStore } = await import("../lib/authStore");
  if (authState) {
    useAuthStore.setState(authState);
  } else {
    useAuthStore.getState().clearAuth();
  }
  const { default: AppRouter } = await import("../AppRouter");
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <NotificationProvider>
          <AppRouter />
        </NotificationProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("Day 9: /pos/menu route guard, split-pane integration, live sync, 409 & empty state", () => {
  beforeEach(async () => {
    localStorage.clear();
    const { useAuthStore } = await import("../lib/authStore");
    useAuthStore.getState().clearAuth();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    catalogStorageMocks.clearCatalog.mockClear();
    catalogStorageMocks.saveCatalog.mockClear();
    catalogStorageMocks.getCatalog.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users from /pos/menu to /login", async () => {
    await renderAppAt("/pos/menu");

    await waitFor(() => {
      expect(screen.getByTestId("login-page")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/login");
  }, 15000);

  it("redirects non-MANAGER roles (e.g. CASHIER) from /pos/menu to /pos/billing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }),
    );
    await renderAppAt("/pos/menu", {
      accessToken: "cashier-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-2", name: "Cashier", role: "CASHIER" },
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe("/pos/billing");
    });
  }, 15000);

  it("integrates Category & Item panels, filters items on category click, and shows empty state with Add First Item CTA", async () => {
    const { default: MenuManagementPage } = await import(
      "../pages/Table_Management/Components/MenuManagement/MenuManagementPage"
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <NotificationProvider>
          <MenuManagementPage />
        </NotificationProvider>
      </QueryClientProvider>,
    );

    // Task 1: Selecting Drinks filters right panel
    const drinksTab = screen.getByRole("tab", { name: /Drinks/i });
    fireEvent.click(drinksTab);
    expect(drinksTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Artisanal Espresso")).toBeInTheDocument();
    expect(screen.queryByText("Truffle Mushroom Soup")).not.toBeInTheDocument();

    // Task 4: Create empty category -> shows friendly empty state
    fireEvent.click(screen.getByRole("button", { name: /Add Category/i }));
    fireEvent.change(screen.getByLabelText(/Category Name/i), {
      target: { value: "Mocktails" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Category/i }));

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Mocktails/i })).toHaveAttribute("aria-selected", "true");
    });
    expect(screen.getByText("No menu items in this category")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add First Item" }));
    expect(screen.getByRole("form", { name: "Add Menu Item Form" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Rename selected category -> updates tab label in place
    fireEvent.click(screen.getByRole("button", { name: "Edit Mocktails" }));
    expect(screen.getByRole("heading", { name: "Edit Category" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Category Name/i), {
      target: { value: "Zero-Proof" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Category/i }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Zero-Proof/i })).toHaveAttribute("aria-selected", "true");
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
    expect(screen.getByRole("form", { name: "Add Menu Item Form" })).toBeInTheDocument();
  }, 15000);

  it("displays 409 Conflict inline alert & error toast on non-empty category delete and duplicate item name", async () => {
    const categories = [{ id: "cat-1", name: "Soups", active: true }];
    const items = [
      {
        id: "item-1",
        categoryId: "cat-1",
        categoryName: "Soups",
        name: "Truffle Mushroom Soup",
        price: 120,
        available: true,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 0,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.startsWith("/api/v1/menu/categories/cat-1") && init?.method === "DELETE") {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              detail: "Cannot deactivate a category while active menu items reference it",
            }),
          };
        }
        if (url === "/api/v1/menu/items" && init?.method === "POST") {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              detail: "An active menu item with this name already exists",
            }),
          };
        }
        if (url.startsWith("/api/v1/menu/categories")) {
          return { ok: true, status: 200, json: async () => categories };
        }
        return { ok: true, status: 200, json: async () => items };
      }),
    );

    await renderAppAt("/pos/menu", {
      accessToken: "manager-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-1", name: "Manager", role: "MANAGER" },
    });

    await waitFor(() => {
      expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    });

    // Attempt to delete non-empty category -> 409 Conflict inline + toast
    fireEvent.click(screen.getByRole("tab", { name: /Soups/i }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Soups" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

    await waitFor(() => {
      expect(screen.getAllByText(/Cannot deactivate a category while active menu items reference it/i).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Attempt to submit duplicate item name -> 409 Conflict inline + toast
    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
    fireEvent.change(screen.getByLabelText(/Item Name/i), {
      target: { value: "Truffle Mushroom Soup" },
    });
    fireEvent.change(screen.getByLabelText(/Price \(₹\)/i), {
      target: { value: "150" },
    });
    fireEvent.click(screen.getByRole("dialog").querySelector('button[type="submit"]')!);

    await waitFor(() => {
      expect(screen.getAllByText(/An active menu item with this name already exists/i).length).toBeGreaterThanOrEqual(1);
    });
  }, 15000);

  it("syncs newly created /pos/menu item into /pos/billing catalog immediately without reload", async () => {
    const categories = [{ id: "cat-1", name: "Soups", active: true }];
    const items = [
      {
        id: "item-1",
        categoryId: "cat-1",
        categoryName: "Soups",
        name: "Truffle Mushroom Soup",
        price: 120,
        available: true,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 0,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === "/api/v1/menu/items" && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as {
            categoryId: string;
            name: string;
            price: number;
          };
          const created = {
            id: "item-2",
            categoryId: body.categoryId,
            categoryName: "Soups",
            name: body.name,
            price: body.price,
            available: true,
            cgstRate: 2.5,
            sgstRate: 2.5,
            vatRate: 0,
            discountPercent: 0,
          };
          items.push(created);
          return { ok: true, status: 201, json: async () => created };
        }
        if (url.startsWith("/api/v1/menu/categories")) {
          return { ok: true, status: 200, json: async () => categories };
        }
        return { ok: true, status: 200, json: async () => [...items] };
      }),
    );

    const { queryClient, unmount } = await renderAppAt("/pos/menu", {
      accessToken: "manager-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-1", name: "Manager", role: "MANAGER" },
    });
    const { useAuthStore } = await import("../lib/authStore");

    await waitFor(() => {
      expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    });

    // Create a new item on /pos/menu
    fireEvent.click(screen.getByRole("button", { name: "Add Item" }));
    fireEvent.change(screen.getByLabelText(/Item Name/i), {
      target: { value: "Roasted Tomato Soup" },
    });
    fireEvent.change(screen.getByLabelText(/Price \(₹\)/i), {
      target: { value: "95" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: /^Category/i }), {
      target: { value: "cat-1" },
    });
    fireEvent.click(screen.getByRole("dialog").querySelector('button[type="submit"]')!);

    await waitFor(() => {
      expect(screen.getByText("Roasted Tomato Soup")).toBeInTheDocument();
    });
    expect(catalogStorageMocks.clearCatalog).toHaveBeenCalled();

    // Render BillingCatalog sharing the same QueryClient & verify immediate live sync
    const { BillingCatalog } = await import(
      "../pages/Table_Management/Components/Billing/BillingCatalog"
    );
    const { useCatalogSync } = await import(
      "../pages/Table_Management/Hooks/useCatalogSync"
    );

    function BillingCatalogHarness() {
      const { data = [] } = useCatalogSync();
      return (
        <BillingCatalog
          filteredDishes={data}
          activeTab="all"
          setActiveTab={() => {}}
          searchQuery=""
          addToCart={() => {}}
          cart={{}}
        />
      );
    }

    expect(useAuthStore.getState().accessToken).toBe("manager-jwt");
    unmount();
    render(
      <QueryClientProvider client={queryClient}>
        <BillingCatalogHarness />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Roasted Tomato Soup")).toBeInTheDocument();
    });
  }, 15000);

  it("renames an active category via PATCH /api/v1/menu/categories/{id} and refreshes tabs", async () => {
    const categories = [{ id: "cat-1", name: "Soups", active: true }];
    const items = [
      {
        id: "item-1",
        categoryId: "cat-1",
        categoryName: "Soups",
        name: "Truffle Mushroom Soup",
        price: 120,
        available: true,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 0,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (
          url === "/api/v1/menu/categories/cat-1" &&
          init?.method === "PATCH"
        ) {
          const body = JSON.parse(String(init.body)) as { name: string };
          categories[0] = { ...categories[0], name: body.name };
          items[0] = { ...items[0], categoryName: body.name };
          return { ok: true, status: 200, json: async () => categories[0] };
        }
        if (url.startsWith("/api/v1/menu/categories")) {
          return { ok: true, status: 200, json: async () => [...categories] };
        }
        return { ok: true, status: 200, json: async () => [...items] };
      }),
    );

    await renderAppAt("/pos/menu", {
      accessToken: "manager-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-1", name: "Manager", role: "MANAGER" },
    });

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Soups/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /Soups/i }));
    fireEvent.click(screen.getByRole("button", { name: "Edit Soups" }));
    fireEvent.change(screen.getByLabelText(/Category Name/i), {
      target: { value: "Hot Soups" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Category/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /Hot Soups/i }),
      ).toHaveAttribute("aria-selected", "true");
    });
  }, 15000);

  it("displays dynamic item counts in All Dishes trigger pill and dietary dropdown options and filters table on apply", async () => {
    const categories = [
      { id: "cat-1", name: "Starters", active: true },
      { id: "cat-2", name: "Main Course", active: true },
    ];
    const items = [
      {
        id: "item-1",
        categoryId: "cat-1",
        categoryName: "Starters",
        name: "Truffle Mushroom Soup",
        price: 120,
        available: true,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 10,
        addons: [{ id: "ad-1", name: "Garlic Croutons", price: 25, available: true }],
      },
      {
        id: "item-2",
        categoryId: "cat-2",
        categoryName: "Main Course",
        name: "Grilled Salmon Steak",
        price: 350,
        available: false,
        cgstRate: 2.5,
        sgstRate: 2.5,
        vatRate: 0,
        discountPercent: 0,
        addons: [],
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.startsWith("/api/v1/menu/categories")) {
          return { ok: true, status: 200, json: async () => categories };
        }
        return { ok: true, status: 200, json: async () => items };
      }),
    );

    await renderAppAt("/pos/menu", {
      accessToken: "manager-jwt",
      tenantId: "HTLGRA0001",
      user: { id: "u-1", name: "Manager", role: "MANAGER" },
    });

    await waitFor(() => {
      expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    });

    const trigger = screen.getByRole("button", { name: /All Items/i });
    expect(trigger).toHaveTextContent("2");

    fireEvent.click(trigger);

    const inStockRow = screen.getByLabelText(/In Stock/i).closest("label")!;
    expect(inStockRow).toHaveTextContent("1");
    const soldOutRow = screen.getByLabelText(/Sold Out/i).closest("label")!;
    expect(soldOutRow).toHaveTextContent("1");
    const discountedRow = screen.getByLabelText(/Discounted/i).closest("label")!;
    expect(discountedRow).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    fireEvent.click(screen.getByLabelText(/In Stock/i));
    fireEvent.click(screen.getByRole("button", { name: "Apply Filter" }));

    expect(screen.getByRole("button", { name: /Filtered Items/i })).toHaveTextContent("1");
    expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    expect(screen.queryByText("Grilled Salmon Steak")).not.toBeInTheDocument();
  }, 15000);
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MenuItemList, type MenuItemListItem } from "./MenuItemList";

afterEach(() => {
  cleanup();
});

const sampleItems: MenuItemListItem[] = [
  {
    id: "item-1",
    categoryId: "cat-starters",
    category: "Starters",
    name: "Paneer Tikka",
    description: "Chargrilled cottage cheese cubes",
    price: 22000,
    available: true,
    cgstRate: 2.5,
    sgstRate: 2.5,
  },
  {
    id: "item-2",
    categoryId: "cat-starters",
    category: "Starters",
    name: "Crispy Corn",
    description: "Spiced golden sweet corn",
    price: 14550,
    available: false,
    cgstRate: 9,
    sgstRate: 9,
  },
  {
    id: "item-3",
    categoryId: "cat-beverages",
    category: "Beverages",
    name: "Masala Chai",
    description: "Spiced Indian tea",
    price: 5000,
    available: true,
    cgstRate: 0,
    sgstRate: 0,
  },
];

describe("MenuItemList", () => {
  it("renders items for the selected category with INR prices, GST badges, and stock status", () => {
    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        selectedCategoryLabel="Starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Starters Items" })
    ).toBeInTheDocument();
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.getByText("Crispy Corn")).toBeInTheDocument();
    expect(screen.queryByText("Masala Chai")).not.toBeInTheDocument();

    expect(screen.getByTestId("menu-item-price-item-1")).toHaveTextContent(
      "₹ 220.00"
    );
    expect(screen.getByTestId("menu-item-price-item-2")).toHaveTextContent(
      "₹ 145.50"
    );

    expect(screen.getByTestId("menu-item-gst-item-1")).toHaveTextContent(
      "GST 5%"
    );
    expect(screen.getByTestId("menu-item-gst-item-2")).toHaveTextContent(
      "GST 18%"
    );

    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "IN STOCK"
    );
    expect(screen.getByTestId("menu-item-status-item-2")).toHaveTextContent(
      "OUT OF STOCK"
    );
  });

  it("filters items using local search input and shows empty state when no match", async () => {
    const user = userEvent.setup();
    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="all"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    const searchInput = screen.getByRole("textbox", {
      name: "Search menu items",
    });

    await user.type(searchInput, "chai");

    expect(screen.getByText("Masala Chai")).toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();
    expect(screen.getByTestId("menu-item-gst-item-3")).toHaveTextContent(
      "GST 0%"
    );

    await user.clear(searchInput);
    await user.type(searchInput, "nonexistent");
    expect(screen.getByText("No items match your search")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.getByText("Masala Chai")).toBeInTheDocument();
  });

  it("renders empty state when selected category has no items", () => {
    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-desserts"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    expect(
      screen.getByText("No menu items in this category")
    ).toBeInTheDocument();
  });

  it("invokes onToggleAvailability, onEdit, and onDelete callbacks", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onToggleAvailability = vi.fn();

    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={onEdit}
        onDelete={onDelete}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });
    expect(paneerSwitch).toHaveAttribute("aria-checked", "true");
    await user.click(paneerSwitch);
    expect(onToggleAvailability).toHaveBeenCalledWith("item-1", false);

    const cornSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Crispy Corn",
    });
    expect(cornSwitch).toHaveAttribute("aria-checked", "false");
    await user.click(cornSwitch);
    expect(onToggleAvailability).toHaveBeenCalledWith("item-2", true);

    await user.click(screen.getByRole("button", { name: "Edit Paneer Tikka" }));
    expect(onEdit).toHaveBeenCalledWith(sampleItems[0]);

    await user.click(
      screen.getByRole("button", { name: "Delete Crispy Corn" })
    );
    expect(onDelete).toHaveBeenCalledWith("item-2");
  });

  it("disables controls appropriately when toggling or deleting an item", () => {
    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        togglingItemIds={new Set(["item-1"])}
        deletingItemIds={new Set(["item-2"])}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    expect(
      screen.getByRole("switch", {
        name: "Toggle availability for Paneer Tikka",
      })
    ).toBeDisabled();

    expect(
      screen.getByRole("button", { name: "Edit Crispy Corn" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Delete Crispy Corn" })
    ).toBeDisabled();
  });

  it("updates availability optimistically, keeps state on success, and ignores stale parent re-renders while pending", async () => {
    const user = userEvent.setup();
    let resolveToggle!: () => void;
    const onToggleAvailability = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveToggle = resolve;
        })
    );

    const { rerender } = render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });

    await user.click(paneerSwitch);

    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "OUT OF STOCK"
    );
    expect(onToggleAvailability).toHaveBeenCalledWith("item-1", false);

    rerender(
      <MenuItemList
        items={[...sampleItems]}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );
    expect(
      screen.getByRole("switch", {
        name: "Toggle availability for Paneer Tikka",
      })
    ).toHaveAttribute("aria-checked", "false");

    resolveToggle();
    await waitFor(() => {
      expect(
        screen.getByRole("switch", {
          name: "Toggle availability for Paneer Tikka",
        })
      ).not.toBeDisabled();
    });

    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "OUT OF STOCK"
    );
  });

  it("rolls back availability and shows dismissible error notification on failure", async () => {
    const user = userEvent.setup();
    let rejectToggle!: (reason?: unknown) => void;
    const onToggleAvailability = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectToggle = reject;
        })
    );

    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });

    await user.click(paneerSwitch);
    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");

    rejectToggle(new Error("Network error while updating Paneer Tikka"));

    await waitFor(() => {
      expect(paneerSwitch).toHaveAttribute("aria-checked", "true");
    });
    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "IN STOCK"
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Network error while updating Paneer Tikka"
    );

    await user.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("prevents duplicate requests when clicking the same item switch while pending", async () => {
    const user = userEvent.setup();
    let resolveToggle!: () => void;
    const onToggleAvailability = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveToggle = resolve;
        })
    );

    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });

    await user.click(paneerSwitch);
    await user.click(paneerSwitch);
    await user.click(paneerSwitch);

    expect(onToggleAvailability).toHaveBeenCalledTimes(1);
    expect(paneerSwitch).toBeDisabled();

    resolveToggle();
    await waitFor(() => {
      expect(paneerSwitch).not.toBeDisabled();
    });
  });

  it("handles concurrent independent item updates without one failure overwriting another item's success", async () => {
    const user = userEvent.setup();
    let rejectItem1!: (reason?: unknown) => void;
    let resolveItem2!: () => void;

    const onToggleAvailability = vi.fn((itemId: string | number) => {
      if (itemId === "item-1") {
        return new Promise<void>((_, reject) => {
          rejectItem1 = reject;
        });
      }
      return new Promise<void>((resolve) => {
        resolveItem2 = resolve;
      });
    });

    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });
    const cornSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Crispy Corn",
    });

    await user.click(paneerSwitch);
    await user.click(cornSwitch);

    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");
    expect(cornSwitch).toHaveAttribute("aria-checked", "true");

    resolveItem2();
    rejectItem1(new Error("Item 1 update failed"));

    await waitFor(() => {
      expect(paneerSwitch).toHaveAttribute("aria-checked", "true");
    });

    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "IN STOCK"
    );
    expect(cornSwitch).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("menu-item-status-item-2")).toHaveTextContent(
      "IN STOCK"
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Item 1 update failed");
  });

  it("handles exact, partial, case-insensitive, whitespace-trimmed search and category changes", async () => {
    const user = userEvent.setup();
    const extraItems: MenuItemListItem[] = [
      ...sampleItems,
      {
        id: "item-4",
        categoryId: "cat-beverages",
        category: "Beverages",
        name: "Paneer Lassi",
        description: "Sweet spiced yogurt drink",
        price: 9000,
        available: true,
        cgstRate: 2.5,
        sgstRate: 2.5,
      },
    ];

    const { rerender } = render(
      <MenuItemList
        items={extraItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    const searchInput = screen.getByRole("textbox", {
      name: "Search menu items",
    });

    await user.type(searchInput, "   ");
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.getByText("Crispy Corn")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Crispy Corn");
    expect(screen.getByText("Crispy Corn")).toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "  pAnEeR  ");
    expect(screen.getByText("Paneer Tikka")).toBeInTheDocument();
    expect(screen.queryByText("Crispy Corn")).not.toBeInTheDocument();
    expect(screen.queryByText("Paneer Lassi")).not.toBeInTheDocument();

    rerender(
      <MenuItemList
        items={extraItems}
        selectedCategoryId="cat-beverages"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );
    expect(screen.getByText("Paneer Lassi")).toBeInTheDocument();
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();
    expect(screen.queryByText("Masala Chai")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("Masala Chai")).toBeInTheDocument();
    expect(screen.getByText("Paneer Lassi")).toBeInTheDocument();
  });

  it("preserves optimistic availability state across local search and clear", async () => {
    const user = userEvent.setup();
    const onToggleAvailability = vi.fn().mockResolvedValue(undefined);

    render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });
    await user.click(paneerSwitch);
    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");

    const searchInput = screen.getByRole("textbox", {
      name: "Search menu items",
    });
    await user.type(searchInput, "Crispy");
    expect(screen.queryByText("Paneer Tikka")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => {
      expect(
        screen.getByRole("switch", {
          name: "Toggle availability for Paneer Tikka",
        })
      ).toHaveAttribute("aria-checked", "false");
    });
    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent(
      "OUT OF STOCK"
    );
  });

  it("renders Add First Item CTA when empty without search query, expands without inner table scroll, and tints sold-out rows", () => {
    const onAddItem = vi.fn();
    const { rerender } = render(
      <MenuItemList
        items={[]}
        selectedCategoryId="cat-empty"
        showToolbar={false}
        showMetaBadges={false}
        onAddItem={onAddItem}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    const addFirstBtn = screen.getByRole("button", { name: "Add First Item" });
    fireEvent.click(addFirstBtn);
    expect(onAddItem).toHaveBeenCalledTimes(1);

    rerender(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="all"
        showToolbar={false}
        showMetaBadges={false}
        onAddItem={onAddItem}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    const tableWrapper = document.querySelector("table")?.parentElement;
    expect(tableWrapper?.className).not.toContain("overflow-y-auto");
    expect(tableWrapper?.className).not.toContain("max-h-[calc(100vh-310px)]");
    expect(tableWrapper?.className).toContain("[&>table]:table-fixed");

    const soldOutRow = screen.getByText("Crispy Corn").closest("tr");
    expect(soldOutRow?.className).toContain("pos-menu-row--out-of-stock");

    rerender(
      <MenuItemList
        items={[
          {
            ...sampleItems[0],
            imageUrl: "data:image/png;base64,iVBORw0KGgo=",
          },
        ]}
        selectedCategoryId="all"
        showToolbar={false}
        showMetaBadges={false}
        onAddItem={onAddItem}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={vi.fn()}
      />
    );

    const thumbnailImg = screen.getByRole("img", { name: "Paneer Tikka" });
    expect(thumbnailImg.className).toContain("object-cover");
    expect(thumbnailImg.className).toContain("object-center");
    expect(thumbnailImg.parentElement?.className).toContain("w-14");
    expect(thumbnailImg.parentElement?.className).toContain("h-14");

    const categoryHeader = screen.getByRole("columnheader", { name: "Category" });
    expect(categoryHeader.className).toContain("text-center");
    const categoryBadge = screen.getByText("Starters").closest("span[title]");
    expect(categoryBadge?.className).toContain("w-[116px]");
    expect(categoryBadge?.className).toContain("rounded-full");
    expect(categoryBadge?.className).toContain("mx-auto");
  });

  it("reconciles row toggle state immediately when Edit modal updates availability back to IN STOCK", async () => {
    const user = userEvent.setup();
    const onToggleAvailability = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <MenuItemList
        items={sampleItems}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    const paneerSwitch = screen.getByRole("switch", {
      name: "Toggle availability for Paneer Tikka",
    });
    await user.click(paneerSwitch);
    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");

    // Parent query settles with available: false
    rerender(
      <MenuItemList
        items={[{ ...sampleItems[0], available: false }, sampleItems[1], sampleItems[2]]}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );
    expect(paneerSwitch).toHaveAttribute("aria-checked", "false");

    // Edit modal turns availability back ON and updates parent items
    rerender(
      <MenuItemList
        items={[{ ...sampleItems[0], available: true }, sampleItems[1], sampleItems[2]]}
        selectedCategoryId="cat-starters"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleAvailability={onToggleAvailability}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole("switch", { name: "Toggle availability for Paneer Tikka" })
      ).toHaveAttribute("aria-checked", "true");
    });
    expect(screen.getByTestId("menu-item-status-item-1")).toHaveTextContent("IN STOCK");
  });
});

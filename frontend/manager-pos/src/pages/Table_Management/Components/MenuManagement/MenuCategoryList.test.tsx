// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MenuCategoryList, type MenuCategoryItem } from "./MenuCategoryList";

afterEach(() => {
  cleanup();
});

const SAMPLE_CATEGORIES: MenuCategoryItem[] = [
  { id: "cat-soups", name: "Soups", active: true },
  { id: "cat-beverages", name: "Beverages", active: true },
  { id: "cat-main", name: "Main Course", active: true },
];

describe("MenuCategoryList", () => {
  it("renders All pill first and categories sorted alphabetically with item count badges", () => {
    render(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId={null}
        itemCounts={{
          "cat-soups": 2,
          "cat-beverages": 5,
        }}
        onSelect={vi.fn()}
      />,
    );

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.getAttribute("data-category"))).toEqual([
      "All",
      "Beverages",
      "Main Course",
      "Soups",
    ]);

    expect(screen.getByTestId("category-total-count").textContent).toBe("3");
    expect(screen.getByTestId("category-count-all").textContent).toBe("7");
    expect(screen.getByTestId("category-count-cat-beverages").textContent).toBe(
      "5",
    );
    expect(screen.getByTestId("category-count-cat-main").textContent).toBe("0");
    expect(screen.getByTestId("category-count-cat-soups").textContent).toBe(
      "2",
    );
  });

  it("auto-selects first sorted category only when showAllOption is false", () => {
    const onSelect = vi.fn();

    render(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId={null}
        showAllOption={false}
        onSelect={onSelect}
      />,
    );

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("cat-beverages");
  });

  it("falls back to All (null) when selected category is removed", () => {
    const onSelect = vi.fn();

    const { rerender } = render(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId="cat-beverages"
        onSelect={onSelect}
      />,
    );

    expect(onSelect).not.toHaveBeenCalled();

    rerender(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES.filter((cat) => cat.id !== "cat-beverages")}
        selectedCategoryId="cat-beverages"
        onSelect={onSelect}
      />,
    );

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("disables Delete button when All is active and invokes Add/Delete callbacks without Edit", () => {
    const onSelect = vi.fn();
    const onAddClick = vi.fn();
    const onDeleteClick = vi.fn();

    const { rerender } = render(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId={null}
        onSelect={onSelect}
        onAddClick={onAddClick}
        onDeleteClick={onDeleteClick}
      />,
    );

    const disabledDeleteBtn = screen.getByRole("button", {
      name: "Select a category to delete",
    }) as HTMLButtonElement;
    expect(disabledDeleteBtn.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Edit /i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add Category" }));
    expect(onAddClick).toHaveBeenCalledTimes(1);

    rerender(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId="cat-main"
        onSelect={onSelect}
        onAddClick={onAddClick}
        onDeleteClick={onDeleteClick}
      />,
    );

    expect(
      screen.getByRole("tab", { name: /Main Course/i }).getAttribute("aria-selected"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Delete Main Course" }));
    expect(onDeleteClick).toHaveBeenCalledTimes(1);
    expect(onDeleteClick).toHaveBeenCalledWith(SAMPLE_CATEGORIES[2]);

    fireEvent.click(screen.getByRole("tab", { name: /Soups/i }));
    expect(onSelect).toHaveBeenCalledWith("cat-soups");
  });

  it("renders Edit button when onEditClick is provided, disabled on All and invoking onEditClick when active", () => {
    const onEditClick = vi.fn();

    const { rerender } = render(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId={null}
        onSelect={vi.fn()}
        onEditClick={onEditClick}
      />,
    );

    const disabledEditBtn = screen.getByRole("button", {
      name: "Select a category to rename",
    }) as HTMLButtonElement;
    expect(disabledEditBtn.disabled).toBe(true);

    rerender(
      <MenuCategoryList
        categories={SAMPLE_CATEGORIES}
        selectedCategoryId="cat-main"
        onSelect={vi.fn()}
        onEditClick={onEditClick}
      />,
    );

    const editBtn = screen.getByRole("button", {
      name: "Edit Main Course",
    }) as HTMLButtonElement;
    expect(editBtn.disabled).toBe(false);
    fireEvent.click(editBtn);
    expect(onEditClick).toHaveBeenCalledTimes(1);
    expect(onEditClick).toHaveBeenCalledWith(SAMPLE_CATEGORIES[2]);
  });

  it("renders loading skeletons and empty state when showAllOption is false", () => {
    const onAddClick = vi.fn();

    const { rerender } = render(
      <MenuCategoryList
        categories={[]}
        isLoading={true}
        showAllOption={false}
        onSelect={vi.fn()}
        onAddClick={onAddClick}
      />,
    );

    expect(
      screen.getByRole("status", { name: "Loading categories" }),
    ).toBeDefined();

    rerender(
      <MenuCategoryList
        categories={[]}
        isLoading={false}
        showAllOption={false}
        onSelect={vi.fn()}
        onAddClick={onAddClick}
      />,
    );

    expect(screen.getByText("No categories yet")).toBeDefined();
  });
});

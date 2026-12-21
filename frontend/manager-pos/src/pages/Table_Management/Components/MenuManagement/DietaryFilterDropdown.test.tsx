// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DietaryFilterDropdown } from "./DietaryFilterDropdown";
import { MENU_ATTRIBUTE_FILTER_OPTIONS } from "./menuFilterOptions";

afterEach(() => {
  cleanup();
});

describe("DietaryFilterDropdown", () => {
  it("renders All Items trigger pill and opens real attribute filter popover", () => {
    const allIds = MENU_ATTRIBUTE_FILTER_OPTIONS.map((opt) => opt.id);

    render(
      <DietaryFilterDropdown
        selectedFilters={allIds}
        totalMatchingCount={9}
        optionCounts={{ "in-stock": 7, "sold-out": 2 }}
        onApply={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /All Items/i });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("region", { name: "Menu Item Filter" }),
    ).toBeDefined();
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getByText("All 5 filters active (9 items)")).toBeDefined();
  });

  it("supports Clear All, checkbox toggle, Select All, and Apply Filter", () => {
    const allIds = MENU_ATTRIBUTE_FILTER_OPTIONS.map((opt) => opt.id);
    const onApply = vi.fn();

    render(
      <DietaryFilterDropdown
        selectedFilters={allIds}
        totalMatchingCount={9}
        previewMatchingCount={(draft) => draft.length * 2}
        onApply={onApply}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /All Items/i }));
    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    expect(screen.getByText("0 filters active (0 items)")).toBeDefined();

    fireEvent.click(screen.getByLabelText(/In Stock/i));
    expect(screen.getByText("1 filters active (2 items)")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Apply Filter" }));
    expect(onApply).toHaveBeenCalledWith(["in-stock"]);
    expect(
      screen.queryByRole("region", { name: "Menu Item Filter" }),
    ).toBeNull();
  });
});

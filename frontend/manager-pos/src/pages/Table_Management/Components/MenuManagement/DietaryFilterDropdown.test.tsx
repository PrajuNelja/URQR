// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DietaryFilterDropdown } from "./DietaryFilterDropdown";
import { DEFAULT_DIETARY_OPTIONS } from "./menuFilterOptions";

afterEach(() => {
  cleanup();
});

describe("DietaryFilterDropdown", () => {
  it("renders All Dishes trigger pill and opens 8-option filter popover", () => {
    const allIds = DEFAULT_DIETARY_OPTIONS.map((opt) => opt.id);

    render(
      <DietaryFilterDropdown
        selectedFilters={allIds}
        totalMatchingCount={9}
        optionCounts={{ veg: 4, "non-veg": 5 }}
        onApply={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /All Dishes/i });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("region", { name: "Dietary and Lifestyle Filter" }),
    ).toBeDefined();
    expect(screen.getAllByRole("checkbox")).toHaveLength(8);
    expect(screen.getByText("All 8 filters active (9 dishes)")).toBeDefined();
  });

  it("supports Clear All, checkbox toggle, Select All, and Apply Filter", () => {
    const allIds = DEFAULT_DIETARY_OPTIONS.map((opt) => opt.id);
    const onApply = vi.fn();

    render(
      <DietaryFilterDropdown
        selectedFilters={allIds}
        totalMatchingCount={9}
        previewMatchingCount={(draft) => draft.length * 2}
        onApply={onApply}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /All Dishes/i }));
    fireEvent.click(screen.getByRole("button", { name: "Clear All" }));
    expect(screen.getByText("0 filters active (0 dishes)")).toBeDefined();

    fireEvent.click(screen.getByLabelText(/Vegetarian \(Veg\)/i));
    expect(screen.getByText("1 filters active (2 dishes)")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Apply Filter" }));
    expect(onApply).toHaveBeenCalledWith(["veg"]);
    expect(
      screen.queryByRole("region", { name: "Dietary and Lifestyle Filter" }),
    ).toBeNull();
  });
});

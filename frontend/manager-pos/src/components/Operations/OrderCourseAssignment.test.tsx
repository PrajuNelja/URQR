import { applyOrderCourseAssignment } from "./applyOrderCourseAssignment";
// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  OrderCourseSelector,
  OrderCourseStagingToggle,
} from "./OrderCourseAssignment";

describe("order course assignment", () => {
  it("adds the selected course to every expanded order line only when staging is enabled", () => {
    const lines = [
      { menuItemId: "dish-1", quantity: 1, notes: "mild" },
      { menuItemId: "dish-1", quantity: 1, notes: "no onion" },
    ];

    expect(applyOrderCourseAssignment(lines, true, 3)).toEqual([
      { ...lines[0], courseNumber: 3 },
      { ...lines[1], courseNumber: 3 },
    ]);
    expect(applyOrderCourseAssignment(lines, false, 3)).toBe(lines);
  });

  it("lets staff enable staging and assign a course to a basket item", () => {
    const onStageChange = vi.fn();
    const onCourseChange = vi.fn();

    render(
      <>
        <OrderCourseStagingToggle checked={false} onChange={onStageChange} />
        <OrderCourseSelector
          itemName="Pasta"
          value={1}
          onChange={onCourseChange}
        />
      </>,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Stage courses" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Course for Pasta" }), {
      target: { value: "3" },
    });

    expect(onStageChange).toHaveBeenCalledWith(true);
    expect(onCourseChange).toHaveBeenCalledWith(3);
  });
});

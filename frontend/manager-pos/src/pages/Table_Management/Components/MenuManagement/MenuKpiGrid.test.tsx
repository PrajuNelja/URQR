// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MenuKpiGrid } from "./MenuKpiGrid";

afterEach(() => {
  cleanup();
});

describe("MenuKpiGrid", () => {
  it("renders Total Items, In Stock, and Sold Out KPI cards with counts", () => {
    render(
      <MenuKpiGrid totalItems={9} inStockCount={7} soldOutCount={2} />,
    );

    expect(screen.getByText("Total Items")).toBeDefined();
    expect(screen.getByText("9")).toBeDefined();
    expect(screen.getByText("In Stock")).toBeDefined();
    expect(screen.getByText("7")).toBeDefined();
    expect(screen.getByText("Sold Out")).toBeDefined();
    expect(screen.getByText("2")).toBeDefined();
  });

  it("renders loading skeleton state", () => {
    render(
      <MenuKpiGrid
        totalItems={0}
        inStockCount={0}
        soldOutCount={0}
        isLoading={true}
      />,
    );

    expect(
      screen.getByRole("status", { name: "Loading menu summary" }),
    ).toBeDefined();
  });
});

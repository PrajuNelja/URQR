// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardBreakdown } from "./DashboardBreakdown";
import type { AnalyticsSummary } from "../../pages/Table_Management/Types/AnalyticsSummary";
import type { OrderView } from "../../pages/Table_Management/Types/Orders";
import type { Dish } from "../../pages/Table_Management/Types/billing.types";

afterEach(() => {
  cleanup();
});

describe("DashboardBreakdown (#paymentBarsContainer)", () => {
  it("renders populated Cash and UPI payment bars with accurate totals and percentages", () => {
    const summary: AnalyticsSummary = {
      grossSalesRevenue: 1000,
      totalOrderCount: 4,
      averageOrderValue: 250,
      paymentBreakdown: [
        { method: "UPI", amount: 620, orderCount: 3 },
        { method: "CASH", amount: 380, orderCount: 1 },
      ],
    };

    const { container } = render(<DashboardBreakdown summary={summary} />);

    expect(screen.getByText("₹1,000.00")).toBeInTheDocument();
    expect(screen.getByText("UPI (QR / Direct Pay)")).toBeInTheDocument();
    expect(screen.getByText("Cash (Drawer Reconciled)")).toBeInTheDocument();
    expect(screen.getByText("62%")).toBeInTheDocument();
    expect(screen.getByText("38%")).toBeInTheDocument();
    expect(screen.getByText("₹620.00")).toBeInTheDocument();
    expect(screen.getByText("₹380.00")).toBeInTheDocument();
    expect(screen.getByText("3 orders")).toBeInTheDocument();
    expect(screen.getByText("1 order")).toBeInTheDocument();

    const upiRow = container.querySelector('[data-mode="upi"]');
    const cashRow = container.querySelector('[data-mode="cash"]');
    expect(upiRow).toHaveAttribute("data-amount", "620");
    expect(cashRow).toHaveAttribute("data-amount", "380");
    expect(container.textContent).not.toContain("NaN");
  });

  it("renders a clean empty state on valid zero-order dates without NaN", () => {
    const zeroSummary: AnalyticsSummary = {
      grossSalesRevenue: 0,
      totalOrderCount: 0,
      averageOrderValue: 0,
      paymentBreakdown: [],
    };

    const { container } = render(<DashboardBreakdown summary={zeroSummary} />);

    expect(container.querySelector("#paymentTotalSettledLabel")).toHaveTextContent(
      "₹0.00",
    );
    expect(
      screen.getByText("No settled payments for this date range."),
    ).toBeInTheDocument();
    expect(container.querySelector("#paymentErrorNotice")).toBeNull();
    expect(container.textContent).not.toContain("NaN");
  });

  it("distinguishes an API error from a zero-order response and wires Retry", () => {
    const onRetry = vi.fn();
    const { container } = render(
      <DashboardBreakdown
        summary={undefined}
        error="Unable to load daily sales."
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Unable to load daily sales.",
    );
    expect(container.querySelector("#paymentEmptyNotice")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("does not invent payment bars when backend omits paymentBreakdown", () => {
    const summary: AnalyticsSummary = {
      grossSalesRevenue: 378,
      totalOrderCount: 1,
      averageOrderValue: 378,
    };

    const { container } = render(<DashboardBreakdown summary={summary} />);

    expect(container.querySelector("#paymentTotalSettledLabel")).toHaveTextContent(
      "₹378.00",
    );
    expect(container.querySelector("#paymentUnavailableNotice")).not.toBeNull();
    expect(container.querySelector('[data-mode="card"]')).toBeNull();
  });

  it("computes Top 5 Selling Items across Units, Revenue, and category pills from live orders", () => {
    const catalog: Dish[] = [
      { id: "m1", name: "Lobster Linguine", category: "Main Course", description: "", price: 360 },
      { id: "s1", name: "Truffle Mushroom Soup", category: "Starters", description: "", price: 120 },
      { id: "b1", name: "Fresh Lime Soda", category: "Beverages", description: "", price: 50 },
      { id: "d1", name: "Belgian Chocolate Lava Cake", category: "Desserts", description: "", price: 110 },
    ];

    const orders: OrderView[] = [
      {
        id: "o1",
        orderNumber: "ORD-1",
        status: "COMPLETED",
        paymentStatus: "PAID",
        subtotal: 360,
        discountTotal: 0,
        taxTotal: 18,
        grandTotal: 378,
        createdBy: "u1",
        createdAt: "2026-11-30T11:23:01Z",
        updatedAt: "2026-11-30T11:23:03Z",
        items: [
          { id: "l1", menuItemId: "m1", name: "Lobster Linguine", price: 360, quantity: 1, discount: 0, cgst: 9, sgst: 9, vat: 0, lineTotal: 378 },
        ],
      },
      {
        id: "o2",
        orderNumber: "ORD-2",
        status: "COMPLETED",
        paymentStatus: "PAID",
        subtotal: 290,
        discountTotal: 0,
        taxTotal: 14.5,
        grandTotal: 304.5,
        createdBy: "u1",
        createdAt: "2026-11-30T11:44:00Z",
        updatedAt: "2026-11-30T11:44:05Z",
        items: [
          { id: "l2", menuItemId: "s1", name: "Truffle Mushroom Soup", price: 120, quantity: 2, discount: 0, cgst: 6, sgst: 6, vat: 0, lineTotal: 252 },
          { id: "l3", menuItemId: "b1", name: "Fresh Lime Soda", price: 50, quantity: 1, discount: 0, cgst: 1.25, sgst: 1.25, vat: 0, lineTotal: 52.5 },
        ],
      },
    ];

    const { container } = render(
      <DashboardBreakdown orders={orders} catalog={catalog} />,
    );

    expect(container.querySelector("#topItemsUnitsLabel")).toHaveTextContent("4");
    expect(screen.getByText("Truffle Mushroom Soup")).toBeInTheDocument();
    expect(screen.getByText("Lobster Linguine")).toBeInTheDocument();
    expect(screen.getByText("Fresh Lime Soda")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Revenue/i }));
    expect(container.querySelector("#topItemsUnitsLabel")).toHaveTextContent("₹682.50");

    fireEvent.click(screen.getByRole("tab", { name: /Mains/i }));
    expect(container.querySelector("#topItemsUnitsLabel")).toHaveTextContent("₹378.00");
    expect(screen.queryByText("Truffle Mushroom Soup")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Sides/i }));
    expect(container.querySelector("#topItemsUnitsLabel")).toHaveTextContent("₹252.00");

    fireEvent.click(screen.getByRole("tab", { name: /Beverages/i }));
    expect(container.querySelector("#topItemsUnitsLabel")).toHaveTextContent("₹52.50");

    fireEvent.click(screen.getByRole("tab", { name: /Desserts/i }));
    expect(container.querySelector("#topItemsEmptyNotice")).not.toBeNull();
  });

  it("renders CASH, UPI, and CARD bars and handles missing or zero-value categories gracefully", () => {
    const summary: AnalyticsSummary = {
      grossSalesRevenue: 1500,
      totalOrderCount: 6,
      averageOrderValue: 250,
      paymentBreakdown: [
        { method: "CASH", amount: 600, orderCount: 2 },
        { method: "UPI", amount: 600, orderCount: 3 },
        { method: "CARD", amount: 300, orderCount: 1 },
      ],
    };

    const { container, rerender } = render(<DashboardBreakdown summary={summary} />);

    expect(screen.getByText("Cash (Drawer Reconciled)")).toBeInTheDocument();
    expect(screen.getByText("UPI (QR / Direct Pay)")).toBeInTheDocument();
    expect(screen.getByText("Card (Credit / Debit Chip)")).toBeInTheDocument();
    expect(container.querySelector('[data-mode="cash"]')).toHaveAttribute("data-amount", "600");
    expect(container.querySelector('[data-mode="upi"]')).toHaveAttribute("data-amount", "600");
    expect(container.querySelector('[data-mode="card"]')).toHaveAttribute("data-amount", "300");

    // Partial breakdown with zero CARD and missing UPI defaults missing/zero categories to 0%
    rerender(
      <DashboardBreakdown
        summary={{
          grossSalesRevenue: 500,
          totalOrderCount: 2,
          averageOrderValue: 250,
          paymentBreakdown: [
            { method: "CASH", amount: 500, orderCount: 2 },
            { method: "CARD", amount: 0, orderCount: 0 },
          ],
        }}
      />,
    );

    expect(container.querySelector('[data-mode="cash"]')).toHaveAttribute("data-amount", "500");
    expect(container.querySelector('[data-mode="upi"]')).toHaveAttribute("data-amount", "0");
    expect(container.querySelector('[data-mode="card"]')).toHaveAttribute("data-amount", "0");
    expect(container.textContent).not.toContain("NaN");
  });
});

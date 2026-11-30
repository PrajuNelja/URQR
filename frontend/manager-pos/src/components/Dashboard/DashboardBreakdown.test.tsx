// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardBreakdown } from "./DashboardBreakdown";
import type { AnalyticsSummary } from "../../pages/Table_Management/Types/AnalyticsSummary";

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

    expect(screen.getByText("₹0.00")).toBeInTheDocument();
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

    expect(screen.getByText("₹378.00")).toBeInTheDocument();
    expect(container.querySelector("#paymentUnavailableNotice")).not.toBeNull();
    expect(container.querySelector('[data-mode="card"]')).toBeNull();
  });
});

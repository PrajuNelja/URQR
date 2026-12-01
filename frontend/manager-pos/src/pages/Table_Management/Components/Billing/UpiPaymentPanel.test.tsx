import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest"; // FIX 1: Added this import
import { UpiPaymentPanel } from "./UpiPaymentPanel";

/**
 * @vitest-environment jsdom
 */

describe("UpiPaymentPanel", () => {
  const defaultProps = {
    totalPaise: 15000,
    hotelUpiId: "hotel@upi",
    isSubmitting: false,
    error: null,
  };

  it("renders the formatted amount correctly", () => {
    render(<UpiPaymentPanel {...defaultProps} />);
    expect(screen.getByText(/150.00/)).toBeInTheDocument();
  });

  it("displays the UPI ID", () => {
    render(<UpiPaymentPanel {...defaultProps} />);
    // FIX 2: Changed getByText to getAllByText to handle multiple matches
    expect(screen.getAllByText(/hotel@upi/i).length).toBeGreaterThan(0);
  });

  it("displays inline error", () => {
    render(<UpiPaymentPanel {...defaultProps} error="Payment failed" />);
    expect(screen.getByText("Payment failed")).toBeInTheDocument();
  });
});
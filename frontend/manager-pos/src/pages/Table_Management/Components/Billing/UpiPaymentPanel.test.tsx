
/* @vitest-environment jsdom */

import {
  render,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";

import {
  describe,
  it,
  expect,
  vi,
  afterEach,
} from "vitest";

import "@testing-library/jest-dom/vitest";

import { UpiPaymentPanel } from "./UpiPaymentPanel";

// Clean up DOM after every test
afterEach(() => {
  cleanup();
});

describe("UpiPaymentPanel", () => {
  const createProps = () => ({
    totalPaise: 15000,
    hotelUpiId: "hotel@upi",
    isSubmitting: false,
    error: null as string | null,
    onConfirm: vi.fn(),
  });

  it("renders the formatted amount correctly", () => {
    render(<UpiPaymentPanel {...createProps()} />);

    expect(screen.getByText(/150\.00/)).toBeInTheDocument();
  });

  it("displays the hotel UPI ID", () => {
    render(<UpiPaymentPanel {...createProps()} />);

    expect(screen.getByText("UPI ID: hotel@upi")).toBeInTheDocument();
  });

  it("displays inline payment error", () => {
    render(
      <UpiPaymentPanel
        {...createProps()}
        error="Payment failed"
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Payment failed"
    );
  });

  it("disables confirm button while submitting", () => {
    render(
      <UpiPaymentPanel
        {...createProps()}
        isSubmitting={true}
      />
    );

    const button = screen.getByRole("button", {
      name: "Processing...",
    });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("calls onConfirm when confirm button is clicked", () => {
    const props = createProps();

    render(<UpiPaymentPanel {...props} />);

    const button = screen.getByRole("button", {
      name: "Confirm UPI Payment",
    });

    fireEvent.click(button);

    expect(props.onConfirm).toHaveBeenCalledTimes(1);
  });

  it("renders the dynamic UPI QR code", () => {
    render(<UpiPaymentPanel {...createProps()} />);

    expect(
      screen.getByRole("img", {
        name: "UPI payment QR code",
      })
    ).toBeInTheDocument();
  });

  it("shows warning when hotel UPI ID is missing", () => {
    render(
      <UpiPaymentPanel
        {...createProps()}
        hotelUpiId=""
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Hotel UPI ID is not configured."
    );

    expect(
      screen.getByRole("button", {
        name: "Confirm UPI Payment",
      })
    ).toBeDisabled();
  });

  it("does not call onConfirm while submitting", () => {
    const props = createProps();

    render(
      <UpiPaymentPanel
        {...props}
        isSubmitting={true}
      />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Processing...",
      })
    );

    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it("allows retrying confirmation when an inline error is shown", () => {
    const props = createProps();

    render(
      <UpiPaymentPanel
        {...props}
        error="Temporary network error"
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Temporary network error"
    );

    const button = screen.getByRole("button", {
      name: "Confirm UPI Payment",
    });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
  });

  it("renders a valid SVG QR element for the configured hotel UPI ID", () => {
    render(<UpiPaymentPanel {...createProps()} hotelUpiId="grand@okicici" />);

    const qr = screen.getByRole("img", { name: "UPI payment QR code" });
    expect(qr.tagName.toLowerCase()).toBe("svg");
    expect(screen.getByText("UPI ID: grand@okicici")).toBeInTheDocument();
  });
});

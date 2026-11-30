// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SelectableGroup } from "./SelectableGroup";
import { PosIcon } from "../Icons/PosIcon";
import { PosCheckoutModal } from "../../pages/Table_Management/Components/Billing/PosCheckoutModal";

afterEach(() => {
  cleanup();
});

const PAYMENT_OPTIONS = [
  { value: "Cash", label: "Cash", icon: <PosIcon name="cash" size={24} aria-hidden="true" /> },
  { value: "UPI", label: "UPI", icon: <PosIcon name="upi" size={24} aria-hidden="true" /> },
  { value: "Card", label: "Card", icon: <PosIcon name="card" size={24} aria-hidden="true" /> },
];

describe("Day 8 Task 2: 3-tab payment selector states and tokens", () => {
  it("applies active, inactive, and keyboard-focusable classes across Cash, UPI, and Card tabs", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    const { rerender } = render(
      <SelectableGroup options={PAYMENT_OPTIONS} value="Cash" onChange={onChange} />
    );

    const radiogroup = screen.getByRole("radiogroup");
    expect(radiogroup.classList.contains("pos-payment-tabs")).toBe(true);

    const cashTab = screen.getByRole("radio", { name: "Cash" });
    const upiTab = screen.getByRole("radio", { name: "UPI" });
    const cardTab = screen.getByRole("radio", { name: "Card" });

    expect(cashTab.classList.contains("pos-payment-tab")).toBe(true);
    expect(cashTab.classList.contains("pos-payment-tab--active")).toBe(true);
    expect(cashTab.getAttribute("aria-checked")).toBe("true");

    expect(upiTab.classList.contains("pos-payment-tab")).toBe(true);
    expect(upiTab.classList.contains("pos-payment-tab--active")).toBe(false);
    expect(upiTab.getAttribute("aria-checked")).toBe("false");

    expect(cardTab.classList.contains("pos-payment-tab")).toBe(true);
    expect(cardTab.classList.contains("pos-payment-tab--active")).toBe(false);
    expect(cardTab.getAttribute("aria-checked")).toBe("false");

    // Keyboard Tab navigation moves sequentially through all 3 payment tabs
    await user.tab();
    expect(document.activeElement).toBe(cashTab);
    await user.tab();
    expect(document.activeElement).toBe(upiTab);
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("UPI");

    await user.tab();
    expect(document.activeElement).toBe(cardTab);
    await user.keyboard(" ");
    expect(onChange).toHaveBeenCalledWith("Card");

    rerender(<SelectableGroup options={PAYMENT_OPTIONS} value="UPI" onChange={onChange} />);
    expect(cashTab.getAttribute("aria-checked")).toBe("false");
    expect(cashTab.classList.contains("pos-payment-tab--active")).toBe(false);
    expect(upiTab.getAttribute("aria-checked")).toBe("true");
    expect(upiTab.classList.contains("pos-payment-tab--active")).toBe(true);
  });

  it("renders PosCheckoutModal 3-tab payment selector with active state switching and token classes", async () => {
    const user = userEvent.setup();

    render(
      <PosCheckoutModal
        isOpen={true}
        onClose={vi.fn()}
        subtotal={200}
        tax={10}
        total={210}
        onConfirmPayment={vi.fn()}
        initialMode="Cash"
      />
    );

    const cashTab = screen.getByRole("radio", { name: "Cash" });
    const upiTab = screen.getByRole("radio", { name: "UPI" });
    const cardTab = screen.getByRole("radio", { name: "Card" });

    expect(cashTab.classList.contains("pos-payment-tab--active")).toBe(true);
    expect(upiTab.classList.contains("pos-payment-tab")).toBe(true);
    expect(cardTab.classList.contains("pos-payment-tab")).toBe(true);

    await user.click(cardTab);
    expect(cardTab.getAttribute("aria-checked")).toBe("true");
    expect(cardTab.classList.contains("pos-payment-tab--active")).toBe(true);
    expect(cashTab.getAttribute("aria-checked")).toBe("false");
    expect(cashTab.classList.contains("pos-payment-tab--active")).toBe(false);
  });
});

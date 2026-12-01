// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import {
  PosIcon,
  CashIcon,
  UpiIcon,
  CardIcon,
  MenuManagementIcon,
  CashTenderIcon,
  CardPaymentIcon,
  UpiQrIcon,
} from "./PosIcon";

afterEach(() => {
  cleanup();
});

describe("Day 8 Task 1: PosIcon cash, upi, and card variants (Asset Library)", () => {
  it("renders accessible cash, upi, and card icons via PosIcon with Day 4 default sizing and strokeWidth", () => {
    const { rerender } = render(<PosIcon name="cash" size={24} />);

    let svg = screen.getByRole("img", { name: "Cash Tender" });
    expect(svg.getAttribute("width")).toBe("24");
    expect(svg.getAttribute("height")).toBe("24");
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("stroke-width")).toBe("1.35");
    expect(svg.getAttribute("stroke-linecap")).toBe("round");
    expect(svg.getAttribute("stroke-linejoin")).toBe("round");
    expect(svg.querySelector("circle")?.getAttribute("stroke-width")).toBe("1.2");

    rerender(<PosIcon name="upi" size={24} />);
    svg = screen.getByRole("img", { name: "UPI QR Code" });
    expect(svg.getAttribute("width")).toBe("24");
    expect(svg.getAttribute("height")).toBe("24");
    expect(svg.getAttribute("stroke-width")).toBe("1.75");

    rerender(<PosIcon name="card" size={24} />);
    svg = screen.getByRole("img", { name: "Credit / Debit Card" });
    expect(svg.getAttribute("width")).toBe("24");
    expect(svg.getAttribute("height")).toBe("24");
    expect(svg.getAttribute("stroke-width")).toBe("1.75");
  });

  it("applies custom size, strokeWidth, tone, and aria-hidden consistently without inner <g> overrides", () => {
    const { container, rerender } = render(
      <PosIcon name="cash" size={28} strokeWidth={2} tone="primaryDark" />
    );

    const cashSvg = screen.getByRole("img", { name: "Cash Tender" });
    expect(cashSvg.getAttribute("width")).toBe("28");
    expect(cashSvg.getAttribute("height")).toBe("28");
    expect(cashSvg.getAttribute("stroke-width")).toBe("2");
    expect(cashSvg.getAttribute("stroke")).toBe("var(--urqr-primary-dark, #5C3D26)");
    expect(cashSvg.querySelector("circle")?.getAttribute("stroke-width")).toBe("2");
    expect(container.querySelector("g[stroke-width]")).toBeNull();

    rerender(<PosIcon name="upi" size={28} strokeWidth={2.25} aria-hidden="true" />);
    const hiddenUpi = container.querySelector("svg");
    expect(hiddenUpi).not.toBeNull();
    expect(hiddenUpi?.getAttribute("aria-hidden")).toBe("true");
    expect(hiddenUpi?.getAttribute("role")).toBeNull();
    expect(hiddenUpi?.getAttribute("stroke-width")).toBe("2.25");
  });

  it("exports standalone CashIcon, UpiIcon, CardIcon and Day 4 Asset Library components cleanly", () => {
    render(
      <div>
        <CashIcon />
        <UpiIcon />
        <CardIcon />
      </div>
    );

    expect(screen.getByRole("img", { name: "Cash Tender" }).getAttribute("width")).toBe("24");
    expect(screen.getByRole("img", { name: "UPI QR Code" }).getAttribute("width")).toBe("24");
    expect(screen.getByRole("img", { name: "Credit / Debit Card" }).getAttribute("width")).toBe("24");
    expect(CashTenderIcon).toBeDefined();
    expect(UpiQrIcon).toBeDefined();
    expect(CardPaymentIcon).toBeDefined();
  });

  it("keeps decorative non-payment icons hidden by default and exposes role=img when labeled", () => {
    const { container, rerender } = render(<PosIcon name="menu" />);
    const decorativeSvg = container.querySelector("svg");
    expect(decorativeSvg?.getAttribute("aria-hidden")).toBe("true");
    expect(decorativeSvg?.getAttribute("role")).toBeNull();

    rerender(<PosIcon name="menu" aria-label="Open menu" />);
    const labeledSvg = screen.getByRole("img", { name: "Open menu" });
    expect(labeledSvg.getAttribute("aria-hidden")).toBeNull();
    expect(labeledSvg.querySelectorAll("path")).toHaveLength(3);
  });

  it("provides dedicated menu-management icon variant and MenuManagementIcon for Day 9 /pos/menu sidebar", () => {
    const { container, rerender } = render(
      <PosIcon name="menu-management" size={19} tone="primary" />
    );

    const sidebarIcon = container.querySelector("svg");
    expect(sidebarIcon).not.toBeNull();
    expect(sidebarIcon?.getAttribute("width")).toBe("19");
    expect(sidebarIcon?.getAttribute("height")).toBe("19");
    expect(sidebarIcon?.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(sidebarIcon?.getAttribute("stroke-width")).toBe("1.75");
    expect(sidebarIcon?.getAttribute("stroke")).toBe("var(--urqr-primary, #8B5E3C)");
    expect(sidebarIcon?.getAttribute("aria-hidden")).toBe("true");
    expect(sidebarIcon?.querySelector("rect")).not.toBeNull();
    expect(sidebarIcon?.querySelectorAll("path").length).toBeGreaterThanOrEqual(4);

    rerender(<PosIcon name="menu-management" size={19} aria-label="Menu" />);
    expect(screen.getByRole("img", { name: "Menu" })).toBeDefined();

    rerender(<MenuManagementIcon size={20} />);
    const standalone = screen.getByRole("img", { name: "Menu Management" });
    expect(standalone.getAttribute("width")).toBe("20");

    rerender(<MenuManagementIcon aria-hidden="true" />);
    const hiddenStandalone = container.querySelector("svg");
    expect(hiddenStandalone?.getAttribute("aria-hidden")).toBe("true");
    expect(hiddenStandalone?.getAttribute("role")).toBeNull();
  });
});

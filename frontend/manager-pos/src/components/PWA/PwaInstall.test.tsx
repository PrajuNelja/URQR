// src/components/PWA/PwaInstall.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { PwaInstallPrompt } from "./PwaInstallPrompt";
import { PwaInstallPill } from "../Header/PwaInstallPill";
import {
  usePwaInstallStore,
  type BeforeInstallPromptEvent,
} from "../../lib/pwaInstallStore";

function createDeferredPrompt(
  outcome: "accepted" | "dismissed" = "accepted",
): BeforeInstallPromptEvent {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const userChoice = Promise.resolve({ outcome, platform: "web" });
  const event = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
  event.prompt = prompt;
  Object.defineProperty(event, "userChoice", { value: userChoice });
  return event;
}

describe("Day 11 Morning Task 1: PwaInstallPrompt & PwaInstallPill", () => {
  beforeEach(() => {
    usePwaInstallStore.getState().resetForTest();
  });

  afterEach(() => {
    cleanup();
    usePwaInstallStore.getState().resetForTest();
    vi.restoreAllMocks();
  });

  it("renders unavailable state in PwaInstallPrompt and PwaInstallPill when no install prompt is available", () => {
    render(
      <>
        <PwaInstallPrompt />
        <PwaInstallPill />
      </>,
    );

    const loginSection = screen.getByTestId("login-pwa-section");
    expect(loginSection.getAttribute("data-pwa-state")).toBe("unavailable");
    expect(screen.getByText("Installation not supported on this browser.")).toBeDefined();

    const pillWrapper = screen.getByTestId("pwa-pill-wrapper");
    expect(pillWrapper.getAttribute("data-pwa-state")).toBe("unavailable");
    expect(screen.getByText("PWA installation is not supported in this browser.")).toBeDefined();
    expect(screen.getByRole("button", { name: "Unavailable" })).toBeDefined();
    expect(screen.getByRole("button", { name: "PWA installation unavailable" })).toBeDefined();
  });

  it("captures beforeinstallprompt event and triggers native prompt on Install App click", async () => {
    const deferred = createDeferredPrompt("accepted");
    render(<PwaInstallPrompt />);

    act(() => {
      window.dispatchEvent(deferred);
    });

    expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe(
      "available",
    );

    const installBtn = screen.getByRole("button", { name: /Install App/i });
    fireEvent.click(installBtn);

    expect(deferred.prompt).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe(
        "installed",
      );
      expect(screen.getByText("URQR POS Installed")).toBeDefined();
      expect(screen.getByText("App Installed")).toBeDefined();
    });
  });

  it("renders installing state while prompt is awaiting userChoice", async () => {
    let resolveChoice!: (value: { outcome: "accepted" | "dismissed"; platform: string }) => void;
    const pendingEvent = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
    pendingEvent.prompt = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(pendingEvent, "userChoice", {
      value: new Promise((resolve) => {
        resolveChoice = resolve;
      }),
    });

    usePwaInstallStore.getState().setDeferredPrompt(pendingEvent);
    render(<PwaInstallPill />);

    const installBtn = screen.getByRole("button", { name: "Install URQR POS on Desktop" });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe(
        "installing",
      );
      expect(
        screen.getByRole("button", { name: "Installing URQR POS" }).hasAttribute("disabled"),
      ).toBe(true);
    });

    await act(async () => {
      resolveChoice({ outcome: "accepted", platform: "web" });
    });

    expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe(
      "installed",
    );
    expect(screen.getByRole("button", { name: "URQR POS Installed" })).toBeDefined();
  });

  it("supports dismissing and restoring across session state in both components", () => {
    usePwaInstallStore.getState().setDeferredPrompt(createDeferredPrompt("accepted"));

    render(
      <>
        <PwaInstallPrompt />
        <PwaInstallPill />
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Dismiss install option/i }));

    expect(screen.getByTestId("login-pwa-dismissed")).toBeDefined();
    expect(screen.getByText("Install prompt dismissed for this session.")).toBeDefined();
    expect(screen.getByTestId("pwa-pill-dismissed")).toBeDefined();
    expect(screen.getByText("Install hidden")).toBeDefined();

    const showButtons = screen.getAllByRole("button", { name: "Show" });
    fireEvent.click(showButtons[0]);

    expect(screen.getByTestId("login-pwa-section").getAttribute("data-pwa-state")).toBe(
      "available",
    );
    expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe(
      "available",
    );
  });

  it("renders hover/focus tooltip description on PwaInstallPill and responds to appinstalled", () => {
    usePwaInstallStore.getState().setDeferredPrompt(createDeferredPrompt("accepted"));
    render(<PwaInstallPill />);

    const installBtn = screen.getByRole("button", { name: "Install URQR POS on Desktop" });
    expect(installBtn.getAttribute("aria-describedby")).toBe("pwa-hover-popover");

    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Install URQR POS");
    expect(tooltip.textContent).toContain(
      "Quick access to your restaurant POS directly from your counter desktop or tablet.",
    );

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });

    expect(screen.getByTestId("pwa-pill-wrapper").getAttribute("data-pwa-state")).toBe(
      "installed",
    );
    expect(tooltip.textContent).toContain("URQR POS Installed");
    expect(tooltip.textContent).toContain(
      "App is installed and ready to launch from your device.",
    );
  });

  it("supports standalone { canInstall, onInstall } props and hideWhenUnavailable", () => {
    const onInstall = vi.fn();

    const { rerender } = render(
      <PwaInstallPrompt canInstall={false} onInstall={onInstall} hideWhenUnavailable />,
    );
    expect(screen.queryByTestId("login-pwa-section")).toBeNull();

    rerender(<PwaInstallPrompt canInstall={true} onInstall={onInstall} hideWhenUnavailable />);
    const section = screen.getByTestId("login-pwa-section");
    expect(section.getAttribute("data-pwa-state")).toBe("available");

    fireEvent.click(screen.getByRole("button", { name: /Install App/i }));
    expect(onInstall).toHaveBeenCalledTimes(1);
  });
});

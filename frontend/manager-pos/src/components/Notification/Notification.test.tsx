// src/components/Notification/Notification.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { Notification } from "./Notification";
import { NotificationProvider } from "./NotificationProvider";
import { useNotification } from "./useNotification";

function ToastTriggerHarness() {
  const { success, error, warning, info } = useNotification();
  return (
    <div>
      <button type="button" onClick={() => success("Order Settled")}>
        Trigger Success
      </button>
      <button type="button" onClick={() => error("Connection Unavailable")}>
        Trigger Error
      </button>
      <button type="button" onClick={() => warning("Session Expiring")}>
        Trigger Warning
      </button>
      <button type="button" onClick={() => info("Header Synced")}>
        Trigger Info
      </button>
    </div>
  );
}

describe("Toast & Notification specification compliance", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders standalone Notification with animate-toast-in, proper ARIA role, and close button", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Notification isOpen={true} type="success" message="Saved" onClose={onClose} />,
    );

    const statusToast = screen.getByRole("status");
    expect(statusToast.className).toContain("animate-toast-in");
    expect(statusToast.className).toContain("border-success");
    expect(statusToast.getAttribute("aria-live")).toBe("polite");

    fireEvent.click(screen.getByRole("button", { name: "Close notification" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Notification isOpen={true} type="error" message="Failed" onClose={onClose} />,
    );
    const alertToast = screen.getByRole("alert");
    expect(alertToast.className).toContain("border-error");
    expect(alertToast.getAttribute("aria-live")).toBe("assertive");
  });

  it("stacks toasts inside #toast-viewport without fixed positioning on individual items and respects variant durations", () => {
    render(
      <NotificationProvider>
        <ToastTriggerHarness />
      </NotificationProvider>,
    );

    const viewport = document.getElementById("toast-viewport");
    expect(viewport).not.toBeNull();
    expect(viewport?.className).toContain("fixed");
    expect(viewport?.className).toContain("z-[1100]");
    expect(viewport?.className).toContain("bottom-4");
    expect(viewport?.className).toContain("right-4");

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Warning" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Error" }));

    const statusToasts = screen.getAllByRole("status");
    const alertToast = screen.getByRole("alert");
    expect(statusToasts).toHaveLength(2);
    expect(alertToast.textContent).toContain("Connection Unavailable");

    // Individual stacked toast items must not be `fixed` so they stack vertically in flex-col
    for (const el of [...statusToasts, alertToast]) {
      expect(el.className).toContain("animate-toast-in");
      expect(el.className).not.toContain("fixed");
    }

    // 4000ms dismisses success, keeps warning (5000ms) and error (6000ms)
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText("Order Settled")).toBeNull();
    expect(screen.getByText("Session Expiring")).toBeDefined();
    expect(screen.getByText("Connection Unavailable")).toBeDefined();

    // +1000ms (5000ms total) dismisses warning, keeps error (6000ms)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Session Expiring")).toBeNull();
    expect(screen.getByText("Connection Unavailable")).toBeDefined();

    // +1000ms (6000ms total) dismisses error
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Connection Unavailable")).toBeNull();
  });

  it("caps visible stacked toasts at maxVisible (3) and allows manual dismiss", () => {
    render(
      <NotificationProvider>
        <ToastTriggerHarness />
      </NotificationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Info" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Warning" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Error" }));

    expect(screen.queryByText("Order Settled")).toBeNull();
    expect(screen.getByText("Header Synced")).toBeDefined();
    expect(screen.getByText("Session Expiring")).toBeDefined();
    expect(screen.getByText("Connection Unavailable")).toBeDefined();

    const closeButtons = screen.getAllByRole("button", { name: "Close notification" });
    fireEvent.click(closeButtons[0]);
    expect(screen.queryByText("Header Synced")).toBeNull();
  });

  it("deduplicates identical active toasts so rapid duplicate triggers never show double messages", () => {
    render(
      <NotificationProvider>
        <ToastTriggerHarness />
      </NotificationProvider>,
    );

    const successBtn = screen.getByRole("button", { name: "Trigger Success" });
    fireEvent.click(successBtn);
    fireEvent.click(successBtn);

    expect(screen.getAllByText("Order Settled")).toHaveLength(1);
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });
});

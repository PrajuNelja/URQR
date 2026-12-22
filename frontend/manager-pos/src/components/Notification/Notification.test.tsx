// src/components/Notification/Notification.test.tsx
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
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

  it("renders NotificationProvider without rendering any bottom toast viewport when triggered", () => {
    render(
      <NotificationProvider>
        <ToastTriggerHarness />
      </NotificationProvider>,
    );

    expect(document.getElementById("toast-viewport")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Info" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Warning" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Error" }));

    expect(document.getElementById("toast-viewport")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

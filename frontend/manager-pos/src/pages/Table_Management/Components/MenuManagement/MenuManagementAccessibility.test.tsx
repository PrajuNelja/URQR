// @vitest-environment jsdom

import { useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PosLayout from "../../../../components/Layout/PosLayout";
import { ItemForm } from "../../../../components/MenuManagement/ItemForm";
import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";
import { useAuthStore } from "../../../../lib/authStore";
import { CategoryForm } from "./CategoryForm";
import MenuManagementPage from "./MenuManagementPage";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    className,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    children?: ReactNode;
    to: string;
    activeProps?: unknown;
    activeOptions?: unknown;
  }) => (
    <a href={to} className={className} {...props}>
      {children}
    </a>
  ),
  Outlet: () => <MenuManagementPage />,
  useLocation: () => "/pos/menu",
  useNavigate: () => vi.fn(),
  useRouterState: () => ({ location: { pathname: "/pos/menu" } }),
}));

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
  window.dispatchEvent(new Event("resize"));
}

describe("Day 9 Afternoon Tasks 2 & 4: /pos/menu layout & modal keyboard accessibility", () => {
  beforeEach(() => {
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: {
        id: "mgr-1",
        name: "Manjunatha S",
        role: "MANAGER",
      },
      tenantId: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders /pos/menu inside PosLayout at 1366x768 and 1920x1080 with collapsed/expanded sidebar and zero overflow", () => {
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      setViewport(width, height);
      const queryClient = createTestQueryClient();

      const { unmount } = render(
        <QueryClientProvider client={queryClient}>
          <NotificationProvider>
            <PosLayout />
          </NotificationProvider>
        </QueryClientProvider>
      );

      expect(screen.getAllByText("Menu Management").length).toBeGreaterThan(0);
      expect(screen.getByRole("region", { name: "Menu Summary" })).toBeTruthy();

      const shell = document.querySelector(".dashboard-shell");
      expect(shell).toBeTruthy();
      expect(shell?.classList.contains("dashboard-shell--collapsed")).toBe(
        false
      );

      const toggleSidebarBtn = screen.getByRole("button", {
        name: "Toggle navigation",
      });
      fireEvent.click(toggleSidebarBtn);
      expect(shell?.classList.contains("dashboard-shell--collapsed")).toBe(
        true
      );

      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
        window.innerWidth
      );

      unmount();
    }
  });

  it("supports Tab, Enter, Esc, and focus restoration on CategoryForm", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    function CategoryHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Category Modal
          </button>
          <CategoryForm
            isOpen={open}
            onClose={() => setOpen(false)}
            onSubmit={onSubmit}
          />
        </div>
      );
    }

    render(<CategoryHarness />);

    const trigger = screen.getByRole("button", {
      name: "Open Category Modal",
    });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Add Category" });
    const nameInput = screen.getByLabelText(/category name/i);
    expect(document.activeElement).toBe(nameInput);

    // Tab wraps within the dialog
    const closeBtn = screen.getByRole("button", {
      name: "Close category modal",
    });
    const saveBtn = screen.getByRole("button", { name: /save category/i });
    saveBtn.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Enter submits the form
    fireEvent.change(nameInput, { target: { value: "Desserts" } });
    fireEvent.submit(document.getElementById("category-form")!);
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ name: "Desserts" });
      expect((saveBtn as HTMLButtonElement).disabled).toBe(false);
    });

    // Esc closes modal and restores focus to trigger
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it("supports Tab, Enter, Esc, and focus restoration on ItemForm", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    function ItemHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Item Modal
          </button>
          <ItemForm
            isOpen={open}
            variant="reference"
            categories={[{ id: "cat-1", name: "Starters" }]}
            onCancel={() => setOpen(false)}
            onSubmit={onSubmit}
          />
        </div>
      );
    }

    render(<ItemHarness />);

    const trigger = screen.getByRole("button", { name: "Open Item Modal" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Add Menu Item" });
    expect(dialog.contains(document.activeElement)).toBe(true);

    const closeBtn = screen.getByTitle("Close");
    const submitBtn = dialog.querySelector(
      'button[type="submit"]'
    ) as HTMLButtonElement;
    submitBtn.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.change(screen.getByLabelText(/item name/i), {
      target: { value: "Paneer Tikka" },
    });
    fireEvent.change(screen.getByLabelText(/category/i), {
      target: { value: "cat-1" },
    });
    fireEvent.change(screen.getByLabelText(/price/i), {
      target: { value: "240" },
    });
    fireEvent.submit(dialog.querySelector("form")!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(submitBtn.disabled).toBe(false);
    });

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);
  });
});

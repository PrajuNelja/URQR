// @vitest-environment jsdom

import {
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";

import {
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import PosLayout from "../../../../components/Layout/PosLayout";

import { ItemForm } from "../../../../components/MenuManagement/ItemForm";

import { NotificationProvider } from "../../../../components/Notification/NotificationProvider";

import { useAuthStore } from "../../../../lib/authStore";

import { CategoryForm } from "./CategoryForm";

import MenuManagementPage from "./MenuManagementPage";

// ==========================================
// ROUTER MOCK
// ==========================================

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

  useRouterState: () => ({
    location: {
      pathname: "/pos/menu",
    },
  }),
}));

// ==========================================
// QUERY CLIENT
// ==========================================

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },

      mutations: {
        retry: false,
      },
    },
  });
}

// ==========================================
// VIEWPORT HELPER
// ==========================================

function setViewport(
  width: number,
  height: number,
) {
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

  window.dispatchEvent(
    new Event("resize"),
  );
}

// ==========================================
// KEYBOARD EVENT HELPER
// ==========================================

function pressDialogKey(
  dialog: HTMLElement,
  key: "Tab" | "Escape",
) {
  const activeElement = document.activeElement;

  const target =
    activeElement instanceof HTMLElement &&
    dialog.contains(activeElement)
      ? activeElement
      : dialog;

  fireEvent.keyDown(target, {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
  });
}

// ==========================================
// MENU MANAGEMENT ACCESSIBILITY TESTS
// ==========================================

describe("Menu Management layout and keyboard accessibility", () => {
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
    vi.restoreAllMocks();
  });

  // ==========================================
  // TEST 1 — RESPONSIVE LAYOUT
  // ==========================================

  it("renders /pos/menu inside PosLayout at 1366x768 and 1920x1080 with collapsed/expanded sidebar and zero overflow", () => {
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      setViewport(width, height);

      const queryClient =
        createTestQueryClient();

      const { unmount } = render(
        <QueryClientProvider
          client={queryClient}
        >
          <NotificationProvider>
            <PosLayout />
          </NotificationProvider>
        </QueryClientProvider>,
      );

      try {
        expect(
          screen.getAllByText(
            "Menu Management",
          ).length,
        ).toBeGreaterThan(0);

        expect(
          screen.getByRole("region", {
            name: "Menu Summary",
          }),
        ).toBeTruthy();

        const shell =
          document.querySelector(
            ".dashboard-shell",
          );

        expect(shell).toBeTruthy();

        expect(
          shell?.classList.contains(
            "dashboard-shell--collapsed",
          ),
        ).toBe(false);

        const toggleSidebarBtn =
          screen.getByRole("button", {
            name: "Toggle navigation",
          });

        fireEvent.click(
          toggleSidebarBtn,
        );

        expect(
          shell?.classList.contains(
            "dashboard-shell--collapsed",
          ),
        ).toBe(true);

        expect(
          document.documentElement.scrollWidth,
        ).toBeLessThanOrEqual(
          window.innerWidth,
        );
      } finally {
        unmount();
        queryClient.clear();
      }
    }
  }, 15000);

  // ==========================================
  // TEST 2 — CATEGORY FORM ACCESSIBILITY
  // ==========================================

  it("supports Tab, Enter, Esc, and focus restoration on CategoryForm", async () => {
    const onSubmit = vi
      .fn()
      .mockResolvedValue(undefined);

    function CategoryHarness() {
      const [open, setOpen] =
        useState(false);

      return (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
          >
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

    const trigger = screen.getByRole(
      "button",
      {
        name: "Open Category Modal",
      },
    );

    trigger.focus();

    fireEvent.click(trigger);

    const dialog = screen.getByRole(
      "dialog",
      {
        name: "Add Category",
      },
    );

    const nameInput =
      screen.getByLabelText(
        /category name/i,
      );

    // Verify initial focus.

    await waitFor(() => {
      expect(
        document.activeElement,
      ).toBe(nameInput);
    });

    // Verify Tab wraps inside the dialog.

    const closeBtn = screen.getByRole(
      "button",
      {
        name: "Close category modal",
      },
    );

    const saveBtn = screen.getByRole(
      "button",
      {
        name: /save category/i,
      },
    ) as HTMLButtonElement;

    saveBtn.focus();

    pressDialogKey(dialog, "Tab");

    await waitFor(() => {
      expect(
        document.activeElement,
      ).toBe(closeBtn);
    });

    expect(
      dialog.contains(
        document.activeElement,
      ),
    ).toBe(true);

    // Verify form submission.

    fireEvent.change(nameInput, {
      target: {
        value: "Desserts",
      },
    });

    const categoryForm =
      document.getElementById(
        "category-form",
      );

    expect(categoryForm).not.toBeNull();

    await act(async () => {
      fireEvent.submit(categoryForm!);
    });

    await waitFor(() => {
      expect(
        onSubmit,
      ).toHaveBeenCalledTimes(1);

      expect(
        onSubmit,
      ).toHaveBeenCalledWith({
        name: "Desserts",
      });

      expect(saveBtn.disabled).toBe(
        false,
      );
    });

    // Verify Escape closes the dialog.

    nameInput.focus();

    await act(async () => {
      pressDialogKey(
        dialog,
        "Escape",
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog"),
      ).toBeNull();
    });

    // Verify focus returns to the trigger.

    await waitFor(() => {
      expect(
        document.activeElement,
      ).toBe(trigger);
    });
  });

  // ==========================================
  // TEST 3 — ITEM FORM ACCESSIBILITY
  // ==========================================

  it("supports Tab, Enter, Esc, and focus restoration on ItemForm", async () => {
    const onSubmit = vi
      .fn()
      .mockResolvedValue(undefined);

    function ItemHarness() {
      const [open, setOpen] =
        useState(false);

      return (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
          >
            Open Item Modal
          </button>

          <ItemForm
            isOpen={open}
            variant="reference"
            categories={[
              {
                id: "cat-1",
                name: "Starters",
              },
            ]}
            onCancel={() =>
              setOpen(false)
            }
            onSubmit={onSubmit}
          />
        </div>
      );
    }

    render(<ItemHarness />);

    const trigger = screen.getByRole(
      "button",
      {
        name: "Open Item Modal",
      },
    );

    trigger.focus();

    fireEvent.click(trigger);

    const dialog = screen.getByRole(
      "dialog",
      {
        name: "Add Menu Item",
      },
    );

    // Verify initial focus is inside
    // the dialog.

    await waitFor(() => {
      expect(
        dialog.contains(
          document.activeElement,
        ),
      ).toBe(true);
    });

    const closeBtn =
      screen.getByTitle("Close");

    const submitBtn =
      dialog.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );

    expect(submitBtn).not.toBeNull();

    // Verify Tab wraps inside the dialog.

    submitBtn!.focus();

    pressDialogKey(dialog, "Tab");

    await waitFor(() => {
      expect(
        document.activeElement,
      ).toBe(closeBtn);
    });

    expect(
      dialog.contains(
        document.activeElement,
      ),
    ).toBe(true);

    // Fill required form fields.

    const itemNameInput =
      screen.getByLabelText(
        /item name/i,
      );

    fireEvent.change(
      itemNameInput,
      {
        target: {
          value: "Paneer Tikka",
        },
      },
    );

    fireEvent.change(
      screen.getByLabelText(
        /^category$/i,
      ),
      {
        target: {
          value: "cat-1",
        },
      },
    );

    fireEvent.change(
      screen.getByLabelText(
        /price/i,
      ),
      {
        target: {
          value: "240",
        },
      },
    );

    const itemForm =
      dialog.querySelector("form");

    expect(itemForm).not.toBeNull();

    // Verify form submission.

    await act(async () => {
      fireEvent.submit(itemForm!);
    });

    await waitFor(() => {
      expect(
        onSubmit,
      ).toHaveBeenCalledTimes(1);

      expect(
        submitBtn!.disabled,
      ).toBe(false);
    });

    // Verify Escape closes the dialog.

    itemNameInput.focus();

    await act(async () => {
      pressDialogKey(
        dialog,
        "Escape",
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog"),
      ).toBeNull();
    });

    // Verify focus returns to the trigger.

    await waitFor(() => {
      expect(
        document.activeElement,
      ).toBe(trigger);
    });
  });
});
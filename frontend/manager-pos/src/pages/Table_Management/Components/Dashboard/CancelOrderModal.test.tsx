// @vitest-environment jsdom

import { useState } from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { OrderView } from "../../Types/Orders";

import { CancelOrderModal } from "./CancelOrderModal";

// ==========================================
// MOCKS
// ==========================================

const mocks = vi.hoisted(() => ({
  cancelOrder: vi.fn(),
  invalidateQueries: vi.fn(),
  isOnline: true,

  auth: {
    accessToken: "test-token",
    tenantId: "test-hotel",

    user: {
      id: "manager-1",
      name: "Test Manager",
      role: "MANAGER",
    },
  },
}));

vi.mock("../Billing/orderApi", () => ({
  cancelOrder: mocks.cancelOrder,
}));

vi.mock("../../../../lib/authStore", () => {
  const useAuthStore = Object.assign(
    (
      selector: (
        state: typeof mocks.auth,
      ) => unknown,
    ) => selector(mocks.auth),

    {
      getState: () => mocks.auth,
    },
  );

  return { useAuthStore };
});

vi.mock("../../Hooks/useNetworkStatus", () => ({
  useNetworkStatus: () => mocks.isOnline,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: mocks.invalidateQueries,
  }),
}));

vi.mock("../../../../queryClient", () => ({
  DASHBOARD_QUERY_KEY: ["dashboard"],
}));

// ==========================================
// TEST ORDER
// ==========================================

function createOrder(
  overrides: Partial<OrderView> = {},
): OrderView {
  return {
    id: "order-1",
    orderNumber: "ORD-1001",

    status: "COMPLETED",
    paymentStatus: "PAID",
    paymentMethod: "CASH",

    subtotal: 400,
    discountTotal: 0,
    taxTotal: 20,
    grandTotal: 420,

    createdBy: "manager-1",

    createdAt: "2026-12-03T08:00:00Z",
    updatedAt: "2026-12-03T08:00:00Z",

    cancelReason: null,

    items: [
      {
        id: "line-1",
        menuItemId: "item-1",
        name: "Paneer Tikka",
        price: 400,
        quantity: 1,
        discount: 0,
        cgst: 10,
        sgst: 10,
        vat: 0,
        lineTotal: 420,
      },
    ],

    ...overrides,
  } as OrderView;
}

// ==========================================
// TEST HELPERS
// ==========================================

function renderModal(
  overrides: Partial<OrderView> = {},
) {
  const onClose = vi.fn();

  const order = createOrder(overrides);

  render(
    <CancelOrderModal
      isOpen={true}
      order={order}
      onClose={onClose}
    />,
  );

  return {
    order,
    onClose,
  };
}

function enterReason(
  reason = "Customer requested cancellation",
) {
  fireEvent.change(
    screen.getByLabelText(
      /cancellation reason/i,
    ),
    {
      target: {
        value: reason,
      },
    },
  );
}

function confirmRefund() {
  fireEvent.click(
    screen.getByRole("checkbox", {
      name: /actual refund has been completed/i,
    }),
  );
}

function getConfirmButton() {
  return screen.getByRole("button", {
    name: /confirm cancellation/i,
  }) as HTMLButtonElement;
}

function createApiError(
  status: number,
  message: string,
) {
  return {
    isAxiosError: true,

    response: {
      status,

      data: {
        message,
      },
    },
  };
}

// ==========================================
// CANCELLATION MODAL TESTS
// ==========================================

describe("CancelOrderModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isOnline = true;

    mocks.auth.accessToken = "test-token";
    mocks.auth.tenantId = "test-hotel";
    mocks.auth.user.role = "MANAGER";

    vi.spyOn(
      navigator,
      "onLine",
      "get",
    ).mockReturnValue(true);

    mocks.invalidateQueries.mockResolvedValue(
      undefined,
    );

    mocks.cancelOrder.mockResolvedValue({
      ...createOrder(),

      status: "CANCELLED",
      cancelReason: "Customer requested cancellation",

      cancelledAt: "2026-12-03T09:00:00Z",

      refundStatus: "REFUNDED",
      refundedAmount: 420,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ========================================
  // TEST 1 — CLOSED MODAL
  // ========================================

  it("does not render when closed", () => {
    render(
      <CancelOrderModal
        isOpen={false}
        order={createOrder()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("dialog"),
    ).toBeNull();
  });

  // ========================================
  // TEST 2 — ORDER DETAILS
  // ========================================

  it("displays the selected order details", () => {
    renderModal();

    expect(
      screen.getByRole("dialog", {
        name: "Cancel Order",
      }),
    ).toBeTruthy();

    expect(
      screen.getByText("ORD-1001"),
    ).toBeTruthy();

    expect(
      screen.getByText("PAID"),
    ).toBeTruthy();

    expect(
      screen.getByText("Manual refund required"),
    ).toBeTruthy();
  });

  // ========================================
  // TEST 3 — EMPTY REASON
  // ========================================

  it("disables confirmation when the reason is empty", () => {
    renderModal();

    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      mocks.cancelOrder,
    ).not.toHaveBeenCalled();
  });

  // ========================================
  // TEST 4 — WHITESPACE REASON
  // ========================================

  it("rejects a whitespace-only reason", () => {
    renderModal();

    enterReason("     ");
    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);
  });

  // ========================================
  // TEST 5 — UNPAID ORDER
  // ========================================

  it("cancels an unpaid order without refund confirmation", async () => {
    const { onClose } = renderModal({
      status: "OPEN",
      paymentStatus: "UNPAID",
    });

    expect(
      screen.queryByRole("checkbox"),
    ).toBeNull();

    enterReason();

    expect(
      getConfirmButton().disabled,
    ).toBe(false);

    fireEvent.click(getConfirmButton());

    await waitFor(() => {
      expect(
        mocks.cancelOrder,
      ).toHaveBeenCalledWith(
        "order-1",
        "Customer requested cancellation",
        false,
      );

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  // ========================================
  // TEST 6 — PAID ORDER WITHOUT REFUND
  // ========================================

  it("requires refund confirmation for a paid order", () => {
    renderModal();

    enterReason();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      mocks.cancelOrder,
    ).not.toHaveBeenCalled();
  });

  // ========================================
  // TEST 7 — PAID ORDER WITH REFUND
  // ========================================

  it("cancels a paid order after refund confirmation", async () => {
    const { onClose } = renderModal();

    enterReason();
    confirmRefund();

    fireEvent.click(getConfirmButton());

    await waitFor(() => {
      expect(
        mocks.cancelOrder,
      ).toHaveBeenCalledWith(
        "order-1",
        "Customer requested cancellation",
        true,
      );

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  // ========================================
  // TEST 8 — PARTIAL PAYMENT
  // ========================================

  it("requires refund confirmation for a partially paid order", async () => {
    renderModal({
      status: "OPEN",
      paymentStatus: "PARTIAL",
    });

    enterReason();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(false);

    fireEvent.click(getConfirmButton());

    await waitFor(() => {
      expect(
        mocks.cancelOrder,
      ).toHaveBeenCalledWith(
        "order-1",
        "Customer requested cancellation",
        true,
      );
    });
  });

  // ========================================
  // TEST 9 — ALREADY CANCELLED
  // ========================================

  it("prevents cancellation of an already cancelled order", () => {
    renderModal({
      status: "CANCELLED",
    });

    enterReason();
    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      screen.getByText("Cannot cancel order"),
    ).toBeTruthy();

    expect(
      mocks.cancelOrder,
    ).not.toHaveBeenCalled();
  });

  // ========================================
  // TEST 10 — CASHIER AUTHORIZATION
  // ========================================

  it("prevents a cashier from cancelling an order", () => {
    mocks.auth.user.role = "CASHIER";

    renderModal();

    enterReason();
    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      screen.getByText("Authorization required"),
    ).toBeTruthy();
  });

  // ========================================
  // TEST 11 — OFFLINE GUARD
  // ========================================

  it("prevents order cancellation while offline", () => {
    mocks.isOnline = false;

    vi.spyOn(
      navigator,
      "onLine",
      "get",
    ).mockReturnValue(false);

    renderModal();

    enterReason();
    confirmRefund();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      screen.getByText(
        "Order cancellation requires an online connection.",
      ),
    ).toBeTruthy();

    expect(
      mocks.cancelOrder,
    ).not.toHaveBeenCalled();
  });

  // ========================================
  // TEST 12 — DUPLICATE SUBMISSION
  // ========================================

  it("prevents duplicate cancellation submissions", async () => {
    let resolveRequest!: () => void;

    mocks.cancelOrder.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const { onClose } = renderModal();

    enterReason();
    confirmRefund();

    const confirmButton = getConfirmButton();

    const form = confirmButton.closest("form")!;

    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    expect(
      mocks.cancelOrder,
    ).toHaveBeenCalledTimes(1);

    expect(
      confirmButton.disabled,
    ).toBe(true);

    await act(async () => {
      resolveRequest();
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  // ========================================
  // TEST 13 — HTTP 400
  // ========================================

  it("displays a backend validation error for HTTP 400", async () => {
    mocks.cancelOrder.mockRejectedValueOnce(
      createApiError(
        400,
        "Invalid cancellation reason",
      ),
    );

    const { onClose } = renderModal();

    enterReason();
    confirmRefund();

    fireEvent.click(getConfirmButton());

    expect(
      await screen.findByText(
        "Invalid cancellation reason",
      ),
    ).toBeTruthy();

    expect(
      onClose,
    ).not.toHaveBeenCalled();

    expect(
      getConfirmButton().disabled,
    ).toBe(false);
  });

  // ========================================
  // TEST 14 — HTTP 403
  // ========================================

  it("displays an authorization error for HTTP 403", async () => {
    mocks.cancelOrder.mockRejectedValueOnce(
      createApiError(403, "Forbidden"),
    );

    renderModal();

    enterReason();
    confirmRefund();

    fireEvent.click(getConfirmButton());

    expect(
      await screen.findByText(
        "Only authorized managers can cancel orders.",
      ),
    ).toBeTruthy();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);
  });

  // ========================================
  // TEST 15 — HTTP 409
  // ========================================

  it("displays a conflict error for HTTP 409", async () => {
    mocks.cancelOrder.mockRejectedValueOnce(
      createApiError(
        409,
        "Order already cancelled",
      ),
    );

    const { onClose } = renderModal();

    enterReason();
    confirmRefund();

    fireEvent.click(getConfirmButton());

    expect(
      await screen.findByText(
        "This order cannot be cancelled in its current state. Refresh the order details.",
      ),
    ).toBeTruthy();

    expect(
      getConfirmButton().disabled,
    ).toBe(true);

    expect(
      onClose,
    ).not.toHaveBeenCalled();

    expect(
      mocks.invalidateQueries,
    ).toHaveBeenCalled();
  });

  // ========================================
  // TEST 16 — DASHBOARD REFRESH
  // ========================================

  it("invalidates Dashboard queries after successful cancellation", async () => {
    const { onClose } = renderModal();

    enterReason();
    confirmRefund();

    fireEvent.click(getConfirmButton());

    await waitFor(() => {
      expect(
        mocks.invalidateQueries,
      ).toHaveBeenCalledWith({
        queryKey: ["dashboard"],
      });

      expect(
        onClose,
      ).toHaveBeenCalledTimes(1);
    });
  });

  // ========================================
  // TEST 17 — ESCAPE KEY
  // ========================================

  it("closes the modal when Escape is pressed", () => {
    const { onClose } = renderModal();

    fireEvent.keyDown(
      screen.getByRole("dialog"),
      {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      },
    );

    expect(
      onClose,
    ).toHaveBeenCalledTimes(1);
  });

  // ========================================
  // TEST 18 — FOCUS RESTORATION
  // ========================================

  it("restores focus to the opening button after closing", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);

      return (
        <>
          <button
            type="button"
            onClick={() => setOpen(true)}
          >
            Open Cancellation
          </button>

          <CancelOrderModal
            isOpen={open}
            order={createOrder()}
            onClose={() => setOpen(false)}
          />
        </>
      );
    }

    render(<Harness />);

    const trigger = screen.getByRole(
      "button",
      {
        name: "Open Cancellation",
      },
    );

    trigger.focus();

    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");

    expect(
      dialog.contains(document.activeElement),
    ).toBe(true);

    fireEvent.keyDown(
      document.activeElement!,
      {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      },
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog"),
      ).toBeNull();

      expect(
        document.activeElement,
      ).toBe(trigger);
    });
  });
});
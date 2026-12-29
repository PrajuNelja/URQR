// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppRouter } from "../AppRouter";
import * as customerApi from "../lib/customerApi";
import {
  advanceMockOrderStatus,
  createChairSplitShare,
  createPublicOrder,
  CustomerApiError,
  fetchChairSplitAccess,
  fetchPublicMenu,
  resetMockCustomerStore,
  setMockApiModeForTests,
} from "../lib/customerApi";
import { createCustomerQueryClient } from "../lib/queryClient";
import { createCustomerMemoryRouter } from "../lib/router";
import { CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setMockApiModeForTests(null);
});

function renderAt(initialEntries: string[]) {
  const queryClient = createCustomerQueryClient();
  const router = createCustomerMemoryRouter(initialEntries);
  return render(
    <QueryClientProvider client={queryClient}>
      <AppRouter router={router} />
    </QueryClientProvider>,
  );
}

describe("Chair-Level Split Bill UI & Pay-Only Flow (1.1–1.27)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetMockCustomerStore();
    setMockApiModeForTests(true);
    useSessionStore.getState().clearSession();
  });

  it("keeps Full Bill default on PaymentPage, supports Equal & Item-Unit split UI, and locks claimed units on 409", async () => {
    const menu = await fetchPublicMenu(CHAIR_ROUTE_SENTINEL, "GRHA1", {
      qrToken: "qr-tok-a1",
    });
    const firstItem = menu.items[0];
    const orderRes = await createPublicOrder(
      CHAIR_ROUTE_SENTINEL,
      "GRHA1",
      {
        items: [{ menuItemId: firstItem.id, quantity: 3 }],
      },
      "idem-split-order-1",
      { qrToken: "qr-tok-a1" },
    );
    advanceMockOrderStatus(orderRes.orderId, "SERVED");

    useSessionStore.getState().setChairSession({
      chairCode: "GRHA1",
      qrToken: "qr-tok-a1",
    });
    if (orderRes.chairSessionToken) {
      useSessionStore.getState().setChairSessionToken("GRHA1", orderRes.chairSessionToken);
    }
    useSessionStore.getState().setActiveOrder({
      orderId: orderRes.orderId,
      orderNumber: orderRes.orderNumber,
      trackingToken: orderRes.trackingToken,
      hotelCode: CHAIR_ROUTE_SENTINEL,
      tableCode: "GRHA1",
      createdAt: orderRes.createdAt,
    });

    renderAt([`/order/${orderRes.orderId}/payment?token=${orderRes.trackingToken}`]);

    // Full Bill stays default (preserving existing checkout layout)
    await waitFor(() => {
      expect(screen.getByTestId("payment-bill-mode-toggle")).toBeInTheDocument();
    });
    expect(screen.getByTestId("confirm-payment-btn")).toBeInTheDocument();

    // Switch to Split Bill
    fireEvent.click(screen.getByTestId("payment-mode-split-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("chair-split-bill-panel")).toBeInTheDocument();
    });

    // Equal mode + increment friends 2 -> 3
    fireEvent.click(screen.getByLabelText("Increase split count"));
    await waitFor(() => {
      expect(screen.getByTestId("split-friends-count")).toHaveTextContent("3");
    });

    // Switch to By Items -> 3 expanded units for quantity=3 (Scenario 1.9)
    fireEvent.click(screen.getByTestId("split-mode-tab-item_unit"));
    let firstUnitTestId = "";
    await waitFor(() => {
      const unitLabel = screen.getAllByText(/#1 of 3/)[0];
      const btn = unitLabel.closest("button");
      expect(btn).toBeTruthy();
      firstUnitTestId = btn?.getAttribute("data-testid") ?? "";
      expect(firstUnitTestId).toMatch(/^split-unit-.+-1$/);
    });
    const firstOrderItemId = firstUnitTestId.replace(/^split-unit-/, "").replace(/-1$/, "");

    // Simulate friend claiming unit #1 while UI is open -> should block duplicate claim (1.1)
    await createChairSplitShare({
      chairCode: "GRHA1",
      orderId: orderRes.orderId,
      trackingToken: orderRes.trackingToken,
      idempotencyKey: "friend-claim-u1",
      payload: {
        splitMode: "ITEM_UNIT",
        method: "UPI",
        units: [{ orderItemId: firstOrderItemId, unitIndex: 1 }],
      },
    });

    const unit1Btn = screen.getByTestId(firstUnitTestId);
    fireEvent.click(unit1Btn);
    fireEvent.click(screen.getByTestId("split-pay-share-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("chair-split-action-error")).toHaveTextContent(/already claimed/i);
    });
  });

  it("opens Pay-Only /c/:chairCode/split flow, settles share via UPI dev outcome, and allows Release", async () => {
    const menu = await fetchPublicMenu(CHAIR_ROUTE_SENTINEL, "GRHA2", {
      qrToken: "qr-tok-a2",
    });
    const orderRes = await createPublicOrder(
      CHAIR_ROUTE_SENTINEL,
      "GRHA2",
      {
        items: [{ menuItemId: menu.items[0].id, quantity: 2 }],
      },
      "idem-split-order-2",
      { qrToken: "qr-tok-a2" },
    );
    advanceMockOrderStatus(orderRes.orderId, "SERVED");

    const access = await fetchChairSplitAccess("GRHA2", "qr-tok-a2");
    expect(access.splitAvailable).toBe(true);
    expect(access.splitJoinToken).toBeTruthy();

    renderAt([`/c/GRHA2/split?t=qr-tok-a2&st=${access.splitJoinToken}`]);

    await waitFor(() => {
      expect(screen.getByTestId("chair-split-bill-panel")).toBeInTheDocument();
    });
    expect(screen.getByText(/Pay-Only Pass/i)).toBeInTheDocument();

    // Custom > remaining shows inline guard
    fireEvent.click(screen.getByTestId("split-mode-tab-custom"));
    const customInput = await screen.findByTestId("split-custom-amount-input");
    fireEvent.change(customInput, { target: { value: "99999" } });
    expect(screen.getByText(/cannot exceed remaining chair balance/i)).toBeInTheDocument();

    // Create Equal split share via UPI -> navigates cleanly to /payment/upi with Cancel & Release option
    fireEvent.click(screen.getByTestId("split-mode-tab-equal"));
    await waitFor(() => {
      expect(screen.getByTestId("split-friends-count")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("split-pay-share-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("self-pay-upi-qr-card")).toBeInTheDocument();
      expect(screen.getByTestId("cancel-split-share-upi-btn")).toBeInTheDocument();
    });

    // Complete UPI payment -> navigates back to Pay-Only split board showing Remaining Balance reduced & Paid ✓
    fireEvent.click(screen.getByTestId("complete-upi-payment-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("chair-split-bill-panel")).toBeInTheDocument();
      expect(screen.getByText(/Paid ✓/i)).toBeInTheDocument();
    });

    // While balance remains > ₹0, official Bill button must stay locked (complete-payment gate)
    expect(screen.getByTestId("split-bill-locked-pill")).toBeInTheDocument();
    expect(screen.getByTestId("open-share-thermal-1")).toBeDisabled();

    // Pay remaining share WITHOUT scanner using Pay Remaining Balance button -> completes full bill!
    fireEvent.click(screen.getByTestId("split-pay-remaining-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("self-pay-upi-qr-card")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("complete-upi-payment-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("chair-split-bill-panel")).toBeInTheDocument();
      expect(screen.getByTestId("open-share-thermal-1")).toBeEnabled();
    });

    // Opening per-share thermal bill once fully paid displays only that share's paid amount
    fireEvent.click(screen.getByTestId("open-share-thermal-1"));
    await waitFor(() => {
      expect(screen.getByTestId("split-share-thermal-modal")).toBeInTheDocument();
      expect(screen.getByTestId("receipt-share-label")).toHaveTextContent("SPLIT SHARE #1");
    });
  });

  it("blocks /receipt while PARTIAL/UNPAID, enables only when complete bill paid, and supports WelcomePage Scenario 1.4", async () => {
    const menu = await fetchPublicMenu(CHAIR_ROUTE_SENTINEL, "GRHA3", {
      qrToken: "qr-tok-a3",
    });
    const orderRes = await createPublicOrder(
      CHAIR_ROUTE_SENTINEL,
      "GRHA3",
      {
        items: [{ menuItemId: menu.items[0].id, quantity: 2 }],
      },
      "idem-split-order-3",
      { qrToken: "qr-tok-a3" },
    );
    advanceMockOrderStatus(orderRes.orderId, "SERVED");

    useSessionStore.getState().setChairSession({
      chairCode: "GRHA3",
      qrToken: "qr-tok-a3",
    });
    useSessionStore.getState().setActiveOrder({
      orderId: orderRes.orderId,
      orderNumber: orderRes.orderNumber,
      trackingToken: orderRes.trackingToken,
      hotelCode: CHAIR_ROUTE_SENTINEL,
      tableCode: "GRHA3",
      createdAt: orderRes.createdAt,
    });

    // Visiting /receipt while UNPAID blocks official bill
    const { unmount } = renderAt([`/order/${orderRes.orderId}/receipt?token=${orderRes.trackingToken}`]);
    await waitFor(() => {
      expect(screen.getByTestId("receipt-unpaid-locked-card")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /Download/i })).not.toBeInTheDocument();
    unmount();

    // Friend 2 scans physical chair QR -> WelcomePage offers Pay-Only Join & Pay Split Share (Scenario 1.4)
    const access = await fetchChairSplitAccess("GRHA3", "qr-tok-a3");
    expect(access.splitAvailable).toBe(true);
    cleanup();
    useSessionStore.getState().clearSession();
    useSessionStore.getState().setChairSession({
      chairCode: "GRHA3",
      qrToken: "qr-tok-a3",
    });
    vi.spyOn(customerApi, "fetchPublicMenu").mockRejectedValueOnce(
      new CustomerApiError({
        code: "CONFLICT",
        status: 409,
        message: "Chair is occupied, please move to another chair.",
      }),
    );
    renderAt([`/c/GRHA3/welcome?t=qr-tok-a3`]);
    await waitFor(() => {
      expect(screen.getByTestId("customer-chair-occupied-dialog")).toBeInTheDocument();
      expect(screen.getByTestId("join-split-pay-btn")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("join-split-pay-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("chair-split-bill-panel")).toBeInTheDocument();
    });
  });
});

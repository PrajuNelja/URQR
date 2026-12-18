// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DashboardOrderDrawer } from "../components/Dashboard/DashboardOrderDrawer";
import { NotificationProvider } from "../components/Notification/NotificationProvider";
import { NetworkBanner } from "../components/NetworkBanner/NetworkBanner";
import { useAuthStore } from "../lib/authStore";
import { bridgeClient } from "../lib/bridge/bridgeClient";
import { centrifugoClient } from "../lib/centrifugo/centrifugoClient";
import { useCentrifugoStore } from "../lib/centrifugo/centrifugoStore";
import * as offlineStorage from "../lib/indexedDB/offlineOrderStorage";
import {
  applyOrderSettlementToCache,
  getOrderDetailQueryKey,
} from "../pages/Table_Management/Components/Dashboard/useOrders";
import {
  resetAutoReceiptPrintRegistry,
  useAutoReceiptPrint,
} from "../pages/Table_Management/Hooks/useAutoReceiptPrint";
import * as networkHook from "../pages/Table_Management/Hooks/useNetworkStatus";
import type { OrderView } from "../pages/Table_Management/Types/Orders";
import type { ReceiptData } from "../pages/Table_Management/Types/billing.types";

const BASE_QR_ORDER: OrderView = {
  id: "ORD-QR-701",
  orderNumber: "ORD-701",
  status: "OPEN",
  paymentStatus: "UNPAID",
  paymentMethod: null,
  cashTendered: null,
  changeDue: null,
  subtotal: 400,
  discountTotal: 0,
  taxTotal: 20,
  grandTotal: 420,
  createdBy: "QR Guest",
  cancelReason: null,
  cancelledAt: null,
  refundStatus: "NONE",
  refundedAmount: 0,
  createdAt: "2026-12-10T06:00:00Z",
  updatedAt: "2026-12-10T06:00:00Z",
  orderSource: "QR_CUSTOMER",
  tableId: "TBL-01",
  tableCode: "T01",
  tableLabel: "Window 1",
  kitchenStatus: "SERVED",
  items: [
    {
      id: "LINE-1",
      menuItemId: "MENU-1",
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
};

const TEST_JWT_PAYLOAD = btoa(
  JSON.stringify({ hotel_id: "HTLGRA0001", uid: "USR-CSH-1", role: "CASHIER" }),
);
const TEST_JWT = `eyJhbGciOiJub25lIn0.${TEST_JWT_PAYLOAD}.sig`;

describe("V8: Live Payment Settlement Sync, Auto-Print Dedupe & Bridge Diagnostics", () => {
  const server = setupServer();
  let queryClient: QueryClient;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: "bypass" });
  });

  beforeEach(() => {
    resetAutoReceiptPrintRegistry();
    useCentrifugoStore.getState().clearOrders();
    useAuthStore.setState({
      tenantId: "HTLGRA0001",
      accessToken: TEST_JWT,
      user: {
        id: "USR-CSH-1",
        name: "cashier@grand.in",
        role: "CASHIER",
      },
    });
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  });

  afterEach(() => {
    cleanup();
    server.resetHandlers();
    vi.restoreAllMocks();
    queryClient.clear();
  });

  afterAll(() => {
    server.close();
  });

  it("handles PAYMENT_RECORDED and ORDER_PAID events, flipping OPEN/UNPAID -> COMPLETED/PAID and hiding Collect Payment immediately", async () => {
    let liveOrder = { ...BASE_QR_ORDER };
    server.use(
      http.get("*/api/v1/orders/ORD-QR-701", () => {
        return HttpResponse.json(liveOrder);
      }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <DashboardOrderDrawer
          orderId="ORD-QR-701"
          isOpen={true}
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("drawer-open-payment-btn")).toBeTruthy();
    });
    expect(document.getElementById("drawerStatusText")?.textContent).toBe("Open");

    // Step 1: PAYMENT_RECORDED arrives over Centrifugo (backend order is now settled)
    liveOrder = {
      ...BASE_QR_ORDER,
      status: "COMPLETED",
      paymentStatus: "PAID",
      paymentMethod: "UPI",
    };
    const recordedEvent = centrifugoClient.handleOrderPublication({
      eventId: "evt-pay-1",
      hotelId: "HTLGRA0001",
      type: "payment.recorded",
      payload: {
        orderId: "ORD-QR-701",
        orderNumber: "ORD-701",
        grandTotal: 420,
        method: "UPI",
      },
    });

    expect(recordedEvent?.eventType).toBe("payment.recorded");
    expect(recordedEvent?.status).toBe("PAID");
    expect(useCentrifugoStore.getState().lastOrderPaid?.orderId).toBe("ORD-QR-701");

    // Update cache with settled event (<1s without reload)
    act(() => {
      applyOrderSettlementToCache(queryClient, "HTLGRA0001", recordedEvent!);
    });

    await waitFor(() => {
      expect(screen.queryByTestId("drawer-open-payment-btn")).toBeNull();
    });
    expect(document.getElementById("drawerStatusText")?.textContent).toBe("Completed");
    const cachedDetail = queryClient.getQueryData<OrderView>(
      getOrderDetailQueryKey("HTLGRA0001", "ORD-QR-701"),
    );
    expect(cachedDetail?.status).toBe("COMPLETED");
    expect(cachedDetail?.paymentStatus).toBe("PAID");
    expect(cachedDetail?.paymentMethod).toBe("UPI");

    // Step 2: ORDER_PAID event also normalizes cleanly
    const paidEvent = centrifugoClient.handleOrderPublication({
      eventId: "evt-paid-2",
      hotelId: "HTLGRA0001",
      type: "ORDER_PAID",
      payload: {
        orderId: "ORD-QR-702",
        orderNumber: "ORD-702",
        grandTotal: 199,
        paymentMethod: "CARD",
      },
    });
    expect(paidEvent?.eventType).toBe("order.paid");
    expect(paidEvent?.status).toBe("PAID");
  });

  it("prints confirmed backend receipt once on settlement without duplicate prints", async () => {
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    localStorage.setItem("tenant_id", "HTLGRA0001");

    const connectSpy = vi.spyOn(bridgeClient, "connect").mockResolvedValue();
    const printSpy = vi.spyOn(bridgeClient, "printReceipt").mockResolvedValue({
      success: true,
      orderId: "ORD-701",
      status: "PRINTED",
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <NotificationProvider>{children}</NotificationProvider>
    );

    const { result } = renderHook(() => useAutoReceiptPrint(), { wrapper });

    const receipt: ReceiptData = {
      orderId: "ORD-701",
      orderNumber: "ORD-701",
      date: "10 Dec 2026",
      time: "15:10",
      items: [{ name: "Paneer Tikka", price: 400, quantity: 1 }],
      subtotal: 400,
      taxRate: 5,
      tax: 20,
      total: 420,
      paymentMethod: "UPI",
      backendReceipt: {
        id: "REC-701",
        receiptNumber: "RCPT-701",
        orderId: "ORD-QR-701",
        createdAt: "2026-12-10T09:40:00Z",
        snapshot: {
          hotelName: "Grand Horizon",
          currency: "INR",
          receiptDetails: { gstin: "29AABCU9603R1ZM" },
          orderNumber: "ORD-701",
          items: [
            {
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
          subtotal: 400,
          discountTotal: 0,
          taxTotal: 20,
          grandTotal: 420,
          paidAt: "2026-12-10T09:40:00Z",
        },
      },
    };

    await act(async () => {
      await result.current.printConfirmedReceipt(receipt, undefined, "UPI");
      await result.current.printConfirmedReceipt(receipt, undefined, "UPI");
    });

    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(printSpy.mock.calls[0][0].billNumber).toBe("RCPT-701");
    expect(printSpy.mock.calls[0][0].openCashDrawer).toBe(false);

    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("exposes Cashier diagnostic banner and modal for offline thermal printer and failed offline replays", async () => {
    vi.spyOn(networkHook, "useNetworkStatus").mockReturnValue(true);
    vi.spyOn(offlineStorage, "getOfflineOrders").mockResolvedValue([
      {
        id: "OFF-FAIL-1",
        storeId: "mock:orders-v2:HTLGRA0001",
        idempotencyKey: "key-fail-1",
        payload: { items: [{ menuItemId: "MENU-1", quantity: 1 }], payments: [{ method: "CASH", amount: 150 }] },
        payablePaise: 15000,
        tenderedPaise: 20000,
        changeDuePaise: 5000,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        paymentMode: "Cash",
        retryCount: 2,
        status: "failed",
        lastError: "Manual verification required: Stock 86'd",
      },
    ]);

    vi.spyOn(bridgeClient, "getState").mockReturnValue({
      status: "ERROR",
      isOnline: false,
      printerStatus: "PRINTER_OFFLINE",
      latencyMs: 0,
      lastHeartbeat: Date.now() - 15_000,
      reconnectAttempts: 3,
      lastMessage: "Bridge COM3 thermal printer offline",
    });

    render(<NetworkBanner />);

    await waitFor(() => {
      expect(screen.getByTestId("network-banner").textContent).toContain(
        "1 order — Failed Sync",
      );
    });
    expect(screen.getByTestId("network-banner-printer-alert").textContent).toContain(
      "Thermal printer offline",
    );

    fireEvent.click(screen.getByTestId("network-banner-diagnostics-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("cashier-diagnostics-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("diagnostics-printer-status").textContent).toBe(
      "PRINTER_OFFLINE",
    );
    expect(screen.getByTestId("diagnostics-queue-item-OFF-FAIL-1").textContent).toContain(
      "Manual verification required: Stock 86'd",
    );
  });
});

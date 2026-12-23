import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  advanceMockOrderStatus,
  createCustomerServiceRequest,
  createPublicOrder,
  createPublicPaymentIntent,
  fetchPublicChairActiveOrders,
  fetchPublicMenu,
  fetchPublicOrder,
  resetMockCustomerStore,
  setMockApiModeForTests,
  setMockOrderPaymentStatus,
  setMockServiceRequestStatusForTests,
  setMockWaiterPaymentSelection,
} from "../lib/customerApi";

interface ScenarioResult {
  totalCheckedOut: number;
  failures: string[];
  modeCounts: Record<string, number>;
}

async function runHundredChairScenario(
  label: string,
  assignMode: (index: number) => {
    flow: "SELF_PAY" | "WAITER_PAY";
    method: "CASH" | "UPI" | "CARD";
  },
): Promise<ScenarioResult> {
  resetMockCustomerStore();
  const failures: string[] = [];
  const modeCounts: Record<string, number> = {};

  // Step 1: 100 concurrent customers scan 100 distinct chair QRs, load menus, and place distinct priced orders
  const createdOrders = await Promise.all(
    Array.from({ length: 100 }, async (_, idx) => {
      const chairCode = `CH${String(idx + 1).padStart(3, "0")}`;
      const qrToken = `tok-${label}-${chairCode}`;
      const menu = await fetchPublicMenu("CHAIR", chairCode, { qrToken });
      expect(menu.tableCode).toBe(chairCode);

      const availableItems = menu.items.filter((entry) => entry.available);
      const item = availableItems[idx % availableItems.length];
      const quantity = (idx % 4) + 1; // Vary quantity per chair so totals differ across chairs
      const created = await createPublicOrder(
        "CHAIR",
        chairCode,
        {
          customerName: `Guest ${idx + 1}`,
          items: [{ menuItemId: item.id, quantity }],
        },
        `idem-order-${label}-${chairCode}`,
      );

      // Compute expected paise strictly from the ordered item + quantity + tax rates
      const subtotal = item.pricePaise * quantity;
      const cgst = Math.round((subtotal * item.cgstRate) / 100);
      const sgst = Math.round((subtotal * item.sgstRate) / 100);
      const expectedTotalPaise = subtotal + cgst + sgst;

      return {
        idx,
        chairCode,
        qrToken,
        created,
        expectedTotalPaise,
      };
    }),
  );

  // Verify 100 unique orderIds and exact chair-scoped order discovery (zero cross-chair leakage)
  const uniqueOrderIds = new Set(createdOrders.map((entry) => entry.created.orderId));
  if (uniqueOrderIds.size !== 100) {
    failures.push(`Expected 100 unique orderIds, got ${uniqueOrderIds.size}`);
  }

  // Step 2: Advance all 100 orders through kitchen to SERVED and verify zero cross-chair bill leakage
  const createdOrderIdsByChair = new Map(createdOrders.map((o) => [o.chairCode, o.created.orderId]));
  await Promise.all(
    createdOrders.map(async ({ chairCode, qrToken, created, expectedTotalPaise }) => {
      advanceMockOrderStatus(created.orderId, "PREPARING");
      advanceMockOrderStatus(created.orderId, "READY");
      advanceMockOrderStatus(created.orderId, "SERVED");

      const active = await fetchPublicChairActiveOrders(chairCode, undefined, qrToken);
      const foreignOrderLeak = active.orders.some(
        (entry) => createdOrderIdsByChair.get(chairCode) !== entry.orderId,
      );
      if (active.chairCode !== chairCode || foreignOrderLeak) {
        failures.push(`Chair ${chairCode} active orders leakage detected`);
      }

      const tracked = await fetchPublicOrder(created.orderId, created.trackingToken);
      if (
        tracked.kitchenStatus !== "SERVED" ||
        tracked.totalPaise !== expectedTotalPaise
      ) {
        failures.push(
          `Chair ${chairCode} state/bill mismatch: status=${tracked.kitchenStatus}, expected ${expectedTotalPaise}, got ${tracked.totalPaise}`,
        );
      }
    }),
  );

  // Step 3: All 100 customers perform payment simultaneously under the scenario mix
  await Promise.all(
    createdOrders.map(async ({ idx, chairCode, qrToken, created, expectedTotalPaise }) => {
      const { flow, method } = assignMode(idx);
      modeCounts[`${flow}:${method}`] = (modeCounts[`${flow}:${method}`] ?? 0) + 1;

      if (flow === "SELF_PAY") {
        if (method !== "UPI" && method !== "CARD") {
          failures.push(`Invalid self-pay method ${method}`);
          return;
        }
        const intent = await createPublicPaymentIntent(
          created.orderId,
          created.trackingToken,
          { method },
          `idem-pay-${label}-${chairCode}`,
        );
        if (intent.amountPaise !== expectedTotalPaise || intent.orderId !== created.orderId) {
          failures.push(
            `Intent mismatch on ${chairCode}: expected ${expectedTotalPaise}, got ${intent.amountPaise}`,
          );
        }
        setMockOrderPaymentStatus(created.orderId, "PAID", method, "Self Checkout");
      } else {
        const call = await createCustomerServiceRequest(
          "CHAIR",
          chairCode,
          {
            requestType: "BILL_SETTLEMENT",
            message: `Pay via Waiter Requested for #${created.orderNumber}`,
          },
          { qrToken },
        );
        setMockWaiterPaymentSelection(created.orderId, method);
        const synced = await fetchPublicOrder(created.orderId, created.trackingToken);
        if (
          synced.waiterPaymentMode !== method ||
          synced.waiterPaymentAmountPaise !== expectedTotalPaise
        ) {
          failures.push(
            `Waiter selection sync mismatch on ${chairCode}: expected ${method}/${expectedTotalPaise}, got ${synced.waiterPaymentMode}/${synced.waiterPaymentAmountPaise}`,
          );
        }
        setMockOrderPaymentStatus(created.orderId, "PAID", method, "Nayana");
        setMockServiceRequestStatusForTests(call.id, "ATTENDED");
      }

      const settled = await fetchPublicOrder(created.orderId, created.trackingToken);
      if (
        settled.paymentStatus !== "PAID" ||
        settled.paymentMethod !== method ||
        settled.totalPaise !== expectedTotalPaise
      ) {
        failures.push(
          `Settled state mismatch on ${chairCode}: status=${settled.paymentStatus}, method=${settled.paymentMethod}, total=${settled.totalPaise}`,
        );
      }
    }),
  );

  return {
    totalCheckedOut: createdOrders.length,
    failures,
    modeCounts,
  };
}

describe("100 concurrent customers multi-chair payment matrix (0 failures tolerance)", () => {
  beforeEach(() => {
    resetMockCustomerStore();
    setMockApiModeForTests(true);
  });

  afterEach(() => {
    setMockApiModeForTests(null);
  });

  it("handles 100 concurrent Self-Pay UPI checkouts with exact chair bill isolation", async () => {
    const res = await runHundredChairScenario("self-upi-100", () => ({
      flow: "SELF_PAY",
      method: "UPI",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "SELF_PAY:UPI": 100 });
  });

  it("handles 100 concurrent Self-Pay Card checkouts with exact chair bill isolation", async () => {
    const res = await runHundredChairScenario("self-card-100", () => ({
      flow: "SELF_PAY",
      method: "CARD",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "SELF_PAY:CARD": 100 });
  });

  it("handles 100 concurrent Pay-via-Waiter Cash checkouts with live notification & exact amounts", async () => {
    const res = await runHundredChairScenario("waiter-cash-100", () => ({
      flow: "WAITER_PAY",
      method: "CASH",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "WAITER_PAY:CASH": 100 });
  });

  it("handles 100 concurrent Pay-via-Waiter UPI checkouts with live QR amount sync", async () => {
    const res = await runHundredChairScenario("waiter-upi-100", () => ({
      flow: "WAITER_PAY",
      method: "UPI",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "WAITER_PAY:UPI": 100 });
  });

  it("handles 100 concurrent Pay-via-Waiter Card checkouts with zero cross-chair leakage", async () => {
    const res = await runHundredChairScenario("waiter-card-100", () => ({
      flow: "WAITER_PAY",
      method: "CARD",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "WAITER_PAY:CARD": 100 });
  });

  it("handles 50% Self-Pay UPI and 50% Self-Pay Card concurrently across 100 chairs", async () => {
    const res = await runHundredChairScenario("self-50-50", (idx) => ({
      flow: "SELF_PAY",
      method: idx < 50 ? "UPI" : "CARD",
    }));
    expect(res.totalCheckedOut).toBe(100);
    expect(res.failures).toEqual([]);
    expect(res.modeCounts).toEqual({ "SELF_PAY:UPI": 50, "SELF_PAY:CARD": 50 });
  });

  it("handles 50% Pay-via-Waiter Cash/Card/UPI paired mixes and 3-way split concurrently across 100 chairs", async () => {
    const cashCardMix = await runHundredChairScenario("waiter-50-cash-50-card", (idx) => ({
      flow: "WAITER_PAY",
      method: idx < 50 ? "CASH" : "CARD",
    }));
    expect(cashCardMix.failures).toEqual([]);
    expect(cashCardMix.modeCounts).toEqual({ "WAITER_PAY:CASH": 50, "WAITER_PAY:CARD": 50 });

    const cashUpiMix = await runHundredChairScenario("waiter-50-cash-50-upi", (idx) => ({
      flow: "WAITER_PAY",
      method: idx < 50 ? "CASH" : "UPI",
    }));
    expect(cashUpiMix.failures).toEqual([]);
    expect(cashUpiMix.modeCounts).toEqual({ "WAITER_PAY:CASH": 50, "WAITER_PAY:UPI": 50 });

    const fullMix = await runHundredChairScenario("all-modes-mix-100", (idx) => {
      if (idx < 25) return { flow: "SELF_PAY", method: "UPI" };
      if (idx < 50) return { flow: "SELF_PAY", method: "CARD" };
      if (idx < 67) return { flow: "WAITER_PAY", method: "CASH" };
      if (idx < 84) return { flow: "WAITER_PAY", method: "UPI" };
      return { flow: "WAITER_PAY", method: "CARD" };
    });
    expect(fullMix.totalCheckedOut).toBe(100);
    expect(fullMix.failures).toEqual([]);
  });
});

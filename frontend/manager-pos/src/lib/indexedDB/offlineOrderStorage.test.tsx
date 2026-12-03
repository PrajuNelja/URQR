// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogRecord, OfflineOrderRecord } from "./posDatabase";

/**
 * In-memory transactional emulator for IndexedDB `offlineOrders` + `catalog`
 * stores that persists across simulated tab close/reopen module reloads.
 */
const idbState = vi.hoisted(() => ({
  offlineOrders: new Map<string, OfflineOrderRecord>(),
  catalog: new Map<string, CatalogRecord>(),
}));

const apiMocks = vi.hoisted(() => ({
  submitOrder: vi.fn(),
  auth: {
    tenantId: "HTLGRA0001" as string | null,
    accessToken: "cashier-jwt-1" as string | null,
  },
}));

vi.mock("./posDatabase", () => {
  const createStoreView = (
    snapshot: Map<string, OfflineOrderRecord>,
    mutated: Map<string, OfflineOrderRecord>,
    isReadWrite: boolean,
  ) => {
    const readAll = () => Array.from(mutated.values());

    return {
      index(indexName: "by-store" | "by-status" | "by-created-at" | "by-idempotency-key") {
        return {
          async get(key: string) {
            if (indexName === "by-idempotency-key") {
              return readAll().find((record) => record.idempotencyKey === key);
            }
            if (indexName === "by-store") {
              return readAll().find((record) => record.storeId === key);
            }
            if (indexName === "by-status") {
              return readAll().find((record) => record.status === key);
            }
            return undefined;
          },
          async getAll(key?: string) {
            if (indexName === "by-store") {
              return key === undefined
                ? readAll()
                : readAll().filter((record) => record.storeId === key);
            }
            return readAll();
          },
        };
      },
      async get(id: string) {
        return mutated.get(id);
      },
      async add(record: OfflineOrderRecord) {
        if (!isReadWrite) {
          throw new Error("Transaction is readonly");
        }
        if (mutated.has(record.id)) {
          throw new Error("Key already exists in offlineOrders");
        }
        const duplicateKey = readAll().some(
          (entry) => entry.idempotencyKey === record.idempotencyKey,
        );
        if (duplicateKey) {
          throw new Error("Unique constraint failed on by-idempotency-key");
        }
        mutated.set(record.id, structuredClone(record));
        return record.id;
      },
      async put(record: OfflineOrderRecord) {
        if (!isReadWrite) {
          throw new Error("Transaction is readonly");
        }
        const duplicateKey = readAll().some(
          (entry) =>
            entry.id !== record.id &&
            entry.idempotencyKey === record.idempotencyKey,
        );
        if (duplicateKey) {
          throw new Error("Unique constraint failed on by-idempotency-key");
        }
        mutated.set(record.id, structuredClone(record));
        return record.id;
      },
      snapshot,
    };
  };

  return {
    POS_DB_NAME: "urqr-manager-pos",
    POS_DB_VERSION: 2,
    getPosDatabase: vi.fn(async () => ({
      transaction(_storeName: "offlineOrders", mode: "readonly" | "readwrite" = "readonly") {
        const view = createStoreView(
          idbState.offlineOrders,
          idbState.offlineOrders,
          mode === "readwrite",
        );
        return {
          objectStore: () => view,
          store: view,
          done: Promise.resolve(),
        };
      },
      async get(storeName: "offlineOrders" | "catalog", key: string) {
        if (storeName === "catalog") {
          return idbState.catalog.get(key);
        }
        return idbState.offlineOrders.get(key);
      },
      async put(storeName: "catalog", record: CatalogRecord) {
        if (storeName === "catalog") {
          idbState.catalog.set(record.storeId, structuredClone(record));
        }
        return record.storeId;
      },
      async getAll(storeName: "catalog") {
        return storeName === "catalog"
          ? Array.from(idbState.catalog.values())
          : [];
      },
      async delete(storeName: "catalog", key: string) {
        if (storeName === "catalog") {
          idbState.catalog.delete(key);
        }
      },
      async getAllFromIndex(
        _storeName: "offlineOrders",
        indexName: "by-store",
        key: string,
      ) {
        if (indexName !== "by-store") return [];
        return Array.from(idbState.offlineOrders.values())
          .filter((record) => record.storeId === key)
          .map((record) => structuredClone(record));
      },
    })),
  };
});

vi.mock("../authStore", () => ({
  useAuthStore: {
    getState: () => apiMocks.auth,
  },
}));

vi.mock("../jwt", () => ({
  decodeJWT: (token: string) => ({
    hotel_id: "HTLGRA0001",
    uid: token === "cashier-jwt-1" ? "cashier-uid-1" : "cashier-uid-2",
  }),
}));

vi.mock("../../pages/Table_Management/Components/Billing/orderApi", () => ({
  submitOrder: apiMocks.submitOrder,
}));

vi.mock("../bridge/bridgeClient", () => ({
  isTauriRuntime: () => false,
}));

import { useCartStore } from "../cartStore";
import { getCatalog, saveCatalog } from "./catalogStorage";
import {
  bufferOfflineOrder,
  getFailedOrderCount,
  getOfflineOrders,
  getPendingOfflineOrders,
  getPendingOrderCount,
  updateOfflineOrderStatus,
} from "./offlineOrderStorage";
import {
  getOfflineQueueStoreId,
  useOfflineOrderReplay,
} from "../../pages/Table_Management/Hooks/useOfflineOrderReplay";

describe("Day 10 Stage 3 Task 1: 10+ offline FIFO drain, tab-close/reopen & Held Cart isolation", () => {
  let online = false;
  let originalLocks: PropertyDescriptor | undefined;

  const storeId = getOfflineQueueStoreId(
    apiMocks.auth.tenantId,
    apiMocks.auth.accessToken,
  )!;

  function makeCashPayload(index: number) {
    return {
      items: [{ menuItemId: `menu-item-${index}`, quantity: 1 }],
      payments: [{ method: "CASH" as const, amount: 120 }],
    };
  }

  function makeHttpError(status: number, code: string) {
    return {
      isAxiosError: true,
      response: { status, data: { code, message: `${code} error` } },
    };
  }

  beforeEach(() => {
    idbState.offlineOrders.clear();
    idbState.catalog.clear();
    useCartStore.setState({ items: [], heldCarts: [] });
    vi.resetAllMocks();
    vi.stubEnv("VITE_ENABLE_MOCKS", "false");
    vi.stubEnv("VITE_ENABLE_OFFLINE_REPLAY", "true");

    online = false;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    localStorage.setItem("tenant_id", apiMocks.auth.tenantId!);
    localStorage.setItem("access_token", apiMocks.auth.accessToken!);

    originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: async (
          _name: string,
          _options: unknown,
          callback: (lock: object) => Promise<void>,
        ) => callback({}),
      },
    });
  });

  afterEach(() => {
    cleanup();
    if (originalLocks) {
      Object.defineProperty(navigator, "locks", originalLocks);
    } else {
      Reflect.deleteProperty(navigator, "locks");
    }
    localStorage.removeItem("tenant_id");
    localStorage.removeItem("access_token");
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("queues 12 offline Cash orders in strict FIFO order with identical timestamps, deduplicates idempotency keys, and rejects conflicts", async () => {
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(1_764_750_000_000);

    for (let i = 1; i <= 12; i += 1) {
      await bufferOfflineOrder({
        storeId,
        idempotencyKey: `offline-key-${i}`,
        payload: makeCashPayload(i),
        payablePaise: 12000,
        tenderedPaise: 15000,
        changeDuePaise: 3000,
      });
    }
    dateSpy.mockRestore();

    // Duplicate retry with identical key + payload returns original record cleanly
    const duplicate = await bufferOfflineOrder({
      storeId,
      idempotencyKey: "offline-key-7",
      payload: makeCashPayload(7),
      payablePaise: 12000,
      tenderedPaise: 15000,
      changeDuePaise: 3000,
    });

    // Conflicting payload under an already-buffered idempotency key is rejected
    await expect(
      bufferOfflineOrder({
        storeId,
        idempotencyKey: "offline-key-7",
        payload: makeCashPayload(99),
        payablePaise: 12000,
        tenderedPaise: 15000,
        changeDuePaise: 3000,
      }),
    ).rejects.toThrow("Idempotency key conflicts with an existing order.");

    const queued = await getPendingOfflineOrders(storeId);
    expect(queued).toHaveLength(12);
    expect(queued.map((o) => o.idempotencyKey)).toEqual(
      Array.from({ length: 12 }, (_, idx) => `offline-key-${idx + 1}`),
    );
    expect(queued.map((o) => o.queueSequence)).toEqual(
      Array.from({ length: 12 }, (_, idx) => idx + 1),
    );
    expect(queued[6].id).toBe(duplicate.id);
    expect(await getPendingOrderCount(storeId)).toBe(12);
  });

  it("recovers 11+ offline orders across simulated tab close/reopen (including interrupted syncing state) and drains with zero duplicates or Held Cart collisions", async () => {
    // 1. Seed catalog store + park 2 Held Carts before queuing offline orders
    await saveCatalog(`prod:${apiMocks.auth.tenantId}`, [
      { id: "menu-item-1", name: "Masala Chai", available: true, price: 40 },
    ]);

    const dateSpy = vi.spyOn(Date, "now");
    dateSpy.mockReturnValueOnce(1_764_750_001_000);
    useCartStore.getState().addItem({
      id: "menu-item-held-1",
      name: "Held Masala Dosa",
      unitPricePaise: 14000,
    });
    useCartStore.getState().holdCurrentCart();

    dateSpy.mockReturnValueOnce(1_764_750_002_000);
    useCartStore.getState().addItem({
      id: "menu-item-held-2",
      name: "Held Filter Coffee",
      unitPricePaise: 6000,
    });
    useCartStore.getState().holdCurrentCart();
    dateSpy.mockRestore();
    expect(useCartStore.getState().heldCarts).toHaveLength(2);
    const heldIds = useCartStore.getState().heldCarts.map((c) => c.id);

    // 2. Buffer 11 offline orders while offline
    const createdRecords: OfflineOrderRecord[] = [];
    for (let i = 1; i <= 11; i += 1) {
      const rec = await bufferOfflineOrder({
        storeId,
        idempotencyKey: `tab-restart-key-${i}`,
        payload: makeCashPayload(i),
        payablePaise: 12000,
        tenderedPaise: 12000,
        changeDuePaise: 0,
      });
      createdRecords.push(rec);
    }

    // Simulate Tab 1 completing #1 and interrupting mid-request (#2 left in 'syncing')
    await updateOfflineOrderStatus(createdRecords[0].id, storeId, {
      status: "synced",
      serverOrderId: "srv-tab-restart-key-1",
    });
    await updateOfflineOrderStatus(createdRecords[1].id, storeId, {
      status: "syncing",
      retryCount: 1,
    });

    // Simulate Tab 1 closing before reconnect
    expect(await getPendingOrderCount(storeId)).toBe(10); // #2 (syncing) + #3..#11 (pending)

    // Held Carts and Catalog store remain 100% intact and collision-free
    expect(useCartStore.getState().heldCarts.map((c) => c.id)).toEqual(heldIds);
    expect(idbState.offlineOrders.size).toBe(11);
    expect(idbState.catalog.size).toBe(1);

    // 3. Reopen Tab 2 offline, then restore network connectivity; inject 400 on #5
    apiMocks.submitOrder.mockImplementation(
      async (_payload: unknown, headers: Record<string, string>) => {
        if (headers["Idempotency-Key"] === "tab-restart-key-5") {
          throw makeHttpError(400, "VALIDATION_FAILED");
        }
        return {
          demo: false,
          orderId: `srv-${headers["Idempotency-Key"]}`,
        };
      },
    );

    renderHook(() =>
      useOfflineOrderReplay(
        storeId,
        apiMocks.auth.tenantId,
        apiMocks.auth.accessToken,
      ),
    );

    expect(apiMocks.submitOrder).not.toHaveBeenCalled();

    // Reconnect online in reopened tab
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(async () => {
      expect(await getPendingOrderCount(storeId)).toBe(0);
    });

    // Order #1 was NOT duplicated; orders #2..#11 replayed sequentially in FIFO order
    expect(
      apiMocks.submitOrder.mock.calls.map((c) => c[1]["Idempotency-Key"]),
    ).toEqual(
      Array.from({ length: 10 }, (_, idx) => `tab-restart-key-${idx + 2}`),
    );

    const finalOrders = await getOfflineOrders(storeId);
    expect(finalOrders).toHaveLength(11);
    expect(await getFailedOrderCount(storeId)).toBe(1);
    expect(finalOrders[4].status).toBe("failed");
    expect(finalOrders[4].lastError).toContain("Manual verification required");
    expect(
      finalOrders.filter((o) => o.status === "synced").map((o) => o.serverOrderId),
    ).toEqual([
      "srv-tab-restart-key-1",
      "srv-tab-restart-key-2",
      "srv-tab-restart-key-3",
      "srv-tab-restart-key-4",
      "srv-tab-restart-key-6",
      "srv-tab-restart-key-7",
      "srv-tab-restart-key-8",
      "srv-tab-restart-key-9",
      "srv-tab-restart-key-10",
      "srv-tab-restart-key-11",
    ]);

    // Held Carts & Catalog store are completely preserved and recallable with zero collisions
    const cachedCatalog = await getCatalog<{ id: string }>(
      `prod:${apiMocks.auth.tenantId}`,
    );
    expect(cachedCatalog).toHaveLength(1);
    expect(useCartStore.getState().heldCarts).toHaveLength(2);

    useCartStore.getState().recallCart(heldIds[0]);
    expect(useCartStore.getState().items[0].productId).toBe("menu-item-held-1");
    expect(useCartStore.getState().heldCarts).toHaveLength(1);
  });
});

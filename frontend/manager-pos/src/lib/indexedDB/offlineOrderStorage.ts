
import { getPosDatabase } from "./posDatabase";

import type {
  OfflineOrderRecord,
} from "./posDatabase";

// ==========================================
// BUFFER ORDER INPUT
// ==========================================

export interface BufferOfflineOrderInput {
  storeId: string;
  idempotencyKey: string;
  payload: unknown;

  payablePaise: number;
  tenderedPaise: number;
  changeDuePaise: number;
}

// ==========================================
// SAVE OFFLINE CASH ORDER
// ==========================================

export async function bufferOfflineOrder(
  input: BufferOfflineOrderInput
): Promise<OfflineOrderRecord> {
  if (
    !input.storeId.trim() ||
    !input.idempotencyKey.trim()
  ) {
    throw new Error(
      "Store ID and idempotency key are required."
    );
  }

  if (
    !Number.isSafeInteger(input.payablePaise) ||
    !Number.isSafeInteger(input.tenderedPaise) ||
    !Number.isSafeInteger(input.changeDuePaise) ||
    input.payablePaise <= 0 ||
    input.tenderedPaise < input.payablePaise ||
    input.changeDuePaise !==
      input.tenderedPaise - input.payablePaise
  ) {
    throw new Error(
      "Invalid offline cash payment amounts."
    );
  }

  const db = await getPosDatabase();

  const transaction = db.transaction(
    "offlineOrders",
    "readwrite"
  );

  const store = transaction.objectStore(
    "offlineOrders"
  );

  // Prevent duplicate buffering.

  const existing = await store
    .index("by-idempotency-key")
    .get(input.idempotencyKey);

  if (existing) {
    if (
      existing.storeId !== input.storeId ||
      existing.payablePaise !== input.payablePaise ||
      existing.tenderedPaise !== input.tenderedPaise ||
      existing.changeDuePaise !== input.changeDuePaise ||
      JSON.stringify(existing.payload) !==
        JSON.stringify(input.payload)
    ) {
      await transaction.done;

      throw new Error(
        "Idempotency key conflicts with an existing order."
      );
    }

    await transaction.done;

    console.info(
      "[OFFLINE ORDERS] Order already buffered:",
      existing.id
    );

    return existing;
  }

  const now = Date.now();
  // Allocate an insertion sequence inside the same read/write transaction.
  // This preserves FIFO even when two orders share a creation timestamp.
  const previousOrders = await store.index("by-store").getAll(input.storeId);
  const queueSequence = previousOrders.reduce(
    (max, entry) => Math.max(max, entry.queueSequence ?? 0), 0
  ) + 1;

  const order: OfflineOrderRecord = {
    id: crypto.randomUUID(),

    storeId: input.storeId,

    idempotencyKey: input.idempotencyKey,

    payload: input.payload,

    paymentMode: "Cash",

    payablePaise: input.payablePaise,

    tenderedPaise: input.tenderedPaise,

    changeDuePaise: input.changeDuePaise,

    status: "pending",

    retryCount: 0,

    queueSequence,
    createdAt: now,

    updatedAt: now,
  };

  try {
    await store.add(order);
    await transaction.done;
  } catch (err) {
    throw new Error(
      `Failed to persist offline order ${order.id}: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }

  console.info(
    "[OFFLINE ORDERS] Order saved locally:",
    order.id
  );
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("urqr:offline-queue-updated"));
  }

  return order;
}

// ==========================================
// GET ORDERS FOR CURRENT STORE
// ==========================================

export async function getOfflineOrders(
  storeId: string
): Promise<OfflineOrderRecord[]> {
  const db = await getPosDatabase();

  const orders = await db.getAllFromIndex(
    "offlineOrders",
    "by-store",
    storeId
  );

  return orders.sort(
    (first, second) =>
      (first.queueSequence !== undefined && second.queueSequence !== undefined)
        ? first.queueSequence - second.queueSequence
        : first.queueSequence !== undefined ? 1
        : second.queueSequence !== undefined ? -1
        : first.createdAt - second.createdAt || first.id.localeCompare(second.id)
  );
}

// ==========================================
// GET PENDING OFFLINE ORDERS
// ==========================================

export async function getPendingOfflineOrders(
  storeId: string
): Promise<OfflineOrderRecord[]> {
  const orders = await getOfflineOrders(
    storeId
  );

  return orders.filter(
    (order) => order.status === "pending"
  );
}

// ==========================================
// GET PENDING ORDER COUNT
// ==========================================

export async function getPendingOrderCount(
  storeId: string
): Promise<number> {
  const orders = await getOfflineOrders(storeId);

  // A replay in progress still needs confirmation, including after a tab closes.
  return orders.filter(
    (order) => order.status === "pending" || order.status === "syncing"
  ).length;
}

// ==========================================
// GET SINGLE OFFLINE ORDER
// ==========================================

export async function getOfflineOrder(
  id: string,
  storeId: string
): Promise<OfflineOrderRecord | undefined> {
  const db = await getPosDatabase();

  const order = await db.get(
    "offlineOrders",
    id
  );

  return order?.storeId === storeId
    ? order
    : undefined;
}

// Update only an order belonging to the active store.
export async function updateOfflineOrderStatus(
  id: string, storeId: string,
  patch: Pick<OfflineOrderRecord, "status"> & Partial<Pick<OfflineOrderRecord, "retryCount" | "lastError" | "serverOrderId">>,
): Promise<void> {
  const db = await getPosDatabase();
  const tx = db.transaction("offlineOrders", "readwrite");
  const order = await tx.store.get(id);
  if (!order || order.storeId !== storeId) {
    await tx.done;
    throw new Error("Offline order not found for this store.");
  }
  await tx.store.put({ ...order, ...patch, updatedAt: Date.now() });
  await tx.done;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("urqr:offline-queue-updated"));
  }
}

// Failed orders remain stored for manager review.
export async function getFailedOrderCount(storeId: string): Promise<number> {
  const orders = await getOfflineOrders(storeId);
  return orders.filter((order) => order.status === "failed").length;
}

export type InventoryAdjustmentInput = {
  quantityDelta: number;
  reason: string;
};

export type PendingInventoryAdjustment = InventoryAdjustmentInput & {
  idempotencyKey: string;
};

export interface InventoryAdjustmentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storageKey(tenantId: string, ingredientId: string): string {
  return `urqr.inventory-adjustment.pending.${encodeURIComponent(tenantId)}.${encodeURIComponent(ingredientId)}`;
}

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readPendingInventoryAdjustment(
  storage: InventoryAdjustmentStorage,
  tenantId: string,
  ingredientId: string,
): PendingInventoryAdjustment | null {
  const serialized = storage.getItem(storageKey(tenantId, ingredientId));
  if (!serialized) return null;
  try {
    const pending = JSON.parse(serialized) as PendingInventoryAdjustment;
    if (
      typeof pending.idempotencyKey === "string"
      && Number.isFinite(pending.quantityDelta)
      && typeof pending.reason === "string"
    ) return pending;
  } catch {
    // A corrupt local entry must not prevent inventory from loading.
  }
  storage.removeItem(storageKey(tenantId, ingredientId));
  return null;
}

export function beginOrResumeInventoryAdjustment(
  storage: InventoryAdjustmentStorage,
  tenantId: string,
  ingredientId: string,
  input: InventoryAdjustmentInput,
  keyFactory: () => string = createIdempotencyKey,
): PendingInventoryAdjustment {
  const reason = input.reason.trim();
  const normalized = { quantityDelta: input.quantityDelta, reason };
  const previous = readPendingInventoryAdjustment(storage, tenantId, ingredientId);
  if (previous) {
    if (previous.quantityDelta !== normalized.quantityDelta || previous.reason !== normalized.reason) {
      throw new Error(
        "Retry the previous stock adjustment with the same quantity and reason before starting another adjustment.",
      );
    }
    return previous;
  }
  const pending = { ...normalized, idempotencyKey: keyFactory() };
  storage.setItem(storageKey(tenantId, ingredientId), JSON.stringify(pending));
  return pending;
}

export function resolveInventoryAdjustment(
  storage: InventoryAdjustmentStorage,
  tenantId: string,
  ingredientId: string,
  idempotencyKey: string,
): void {
  const key = storageKey(tenantId, ingredientId);
  const pending = readPendingInventoryAdjustment(storage, tenantId, ingredientId);
  if (pending?.idempotencyKey === idempotencyKey) storage.removeItem(key);
}

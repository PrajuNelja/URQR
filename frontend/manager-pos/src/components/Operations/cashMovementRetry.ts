export type CashMovementInput = {
  type: "PAID_IN" | "PAID_OUT" | "ADJUSTMENT";
  amount: number;
  reason: string;
};

export type PendingCashMovement = CashMovementInput & {
  idempotencyKey: string;
};

export interface CashMovementStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storageKey(tenantId: string, shiftId: string): string {
  return `urqr.cash-movement.pending.${encodeURIComponent(tenantId)}.${encodeURIComponent(shiftId)}`;
}

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readPendingCashMovement(
  storage: CashMovementStorage,
  tenantId: string,
  shiftId: string,
): PendingCashMovement | null {
  const key = storageKey(tenantId, shiftId);
  const serialized = storage.getItem(key);
  if (!serialized) return null;
  try {
    const pending = JSON.parse(serialized) as PendingCashMovement;
    if (
      ["PAID_IN", "PAID_OUT", "ADJUSTMENT"].includes(pending.type)
      && Number.isFinite(pending.amount)
      && typeof pending.reason === "string"
      && typeof pending.idempotencyKey === "string"
      && pending.idempotencyKey.length > 0
    ) return pending;
  } catch {
    // Ignore a corrupt browser entry and allow a fresh movement.
  }
  storage.removeItem(key);
  return null;
}

export function beginOrResumeCashMovement(
  storage: CashMovementStorage,
  tenantId: string,
  shiftId: string,
  input: CashMovementInput,
  keyFactory: () => string = createIdempotencyKey,
): PendingCashMovement {
  const normalized = { ...input, reason: input.reason.trim() };
  const previous = readPendingCashMovement(storage, tenantId, shiftId);
  if (previous) {
    if (
      previous.type !== normalized.type
      || previous.amount !== normalized.amount
      || previous.reason !== normalized.reason
    ) {
      throw new Error(
        "Retry the previous cash movement with the same type, amount, and reason before starting another one.",
      );
    }
    return previous;
  }
  const pending = { ...normalized, idempotencyKey: keyFactory() };
  storage.setItem(storageKey(tenantId, shiftId), JSON.stringify(pending));
  return pending;
}

export function resolveCashMovement(
  storage: CashMovementStorage,
  tenantId: string,
  shiftId: string,
  idempotencyKey: string,
): void {
  const key = storageKey(tenantId, shiftId);
  const pending = readPendingCashMovement(storage, tenantId, shiftId);
  if (pending?.idempotencyKey === idempotencyKey) storage.removeItem(key);
}

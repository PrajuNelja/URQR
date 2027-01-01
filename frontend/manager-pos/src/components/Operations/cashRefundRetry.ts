export type CashRefundInput = {
  amount: number;
  reason: string;
};

export type PendingCashRefund = CashRefundInput & {
  idempotencyKey: string;
};

export interface CashRefundStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storageKey(tenantId: string, shiftId: string, paymentId: string): string {
  return `urqr.cash-refund.pending.${encodeURIComponent(tenantId)}.${encodeURIComponent(shiftId)}.${encodeURIComponent(paymentId)}`;
}

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readPendingCashRefund(
  storage: CashRefundStorage,
  tenantId: string,
  shiftId: string,
  paymentId: string,
): PendingCashRefund | null {
  const key = storageKey(tenantId, shiftId, paymentId);
  const serialized = storage.getItem(key);
  if (!serialized) return null;
  try {
    const pending = JSON.parse(serialized) as PendingCashRefund;
    if (
      typeof pending.idempotencyKey === "string"
      && pending.idempotencyKey.length > 0
      && Number.isFinite(pending.amount)
      && typeof pending.reason === "string"
    ) return pending;
  } catch {
    // A malformed local entry can be replaced by a fresh request.
  }
  storage.removeItem(key);
  return null;
}

export function beginOrResumeCashRefund(
  storage: CashRefundStorage,
  tenantId: string,
  shiftId: string,
  paymentId: string,
  input: CashRefundInput,
  keyFactory: () => string = createIdempotencyKey,
): PendingCashRefund {
  const normalized = { amount: input.amount, reason: input.reason.trim() };
  const previous = readPendingCashRefund(storage, tenantId, shiftId, paymentId);
  if (previous) {
    if (previous.amount !== normalized.amount || previous.reason !== normalized.reason) {
      throw new Error(
        "Retry the previous cash refund with the same amount and reason before starting another refund.",
      );
    }
    return previous;
  }
  const pending = { ...normalized, idempotencyKey: keyFactory() };
  storage.setItem(storageKey(tenantId, shiftId, paymentId), JSON.stringify(pending));
  return pending;
}

export function resolveCashRefund(
  storage: CashRefundStorage,
  tenantId: string,
  shiftId: string,
  paymentId: string,
  idempotencyKey: string,
): void {
  const key = storageKey(tenantId, shiftId, paymentId);
  const pending = readPendingCashRefund(storage, tenantId, shiftId, paymentId);
  if (pending?.idempotencyKey === idempotencyKey) storage.removeItem(key);
}

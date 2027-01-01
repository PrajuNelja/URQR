export type OnlineRefundInput = {
  amount: number;
  reason: string;
};

export type PendingOnlineRefund = OnlineRefundInput & {
  idempotencyKey: string;
};

export interface OnlineRefundStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function storageKey(tenantId: string, paymentId: string): string {
  return `urqr.online-refund.pending.${encodeURIComponent(tenantId)}.${encodeURIComponent(paymentId)}`;
}

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readPendingOnlineRefund(
  storage: OnlineRefundStorage,
  tenantId: string,
  paymentId: string,
): PendingOnlineRefund | null {
  const key = storageKey(tenantId, paymentId);
  const serialized = storage.getItem(key);
  if (!serialized) return null;
  try {
    const pending = JSON.parse(serialized) as PendingOnlineRefund;
    if (
      typeof pending.idempotencyKey === "string"
      && pending.idempotencyKey.length > 0
      && Number.isFinite(pending.amount)
      && typeof pending.reason === "string"
    ) return pending;
  } catch {
    // Ignore a corrupt browser entry and let the Manager start a fresh request.
  }
  storage.removeItem(key);
  return null;
}

export function beginOrResumeOnlineRefund(
  storage: OnlineRefundStorage,
  tenantId: string,
  paymentId: string,
  input: OnlineRefundInput,
  keyFactory: () => string = createIdempotencyKey,
): PendingOnlineRefund {
  const normalized = { amount: input.amount, reason: input.reason.trim() };
  const previous = readPendingOnlineRefund(storage, tenantId, paymentId);
  if (previous) {
    if (previous.amount !== normalized.amount || previous.reason !== normalized.reason) {
      throw new Error(
        "Retry the previous refund with the same amount and reason before starting another refund.",
      );
    }
    return previous;
  }
  const pending = { ...normalized, idempotencyKey: keyFactory() };
  storage.setItem(storageKey(tenantId, paymentId), JSON.stringify(pending));
  return pending;
}

export function resolveOnlineRefund(
  storage: OnlineRefundStorage,
  tenantId: string,
  paymentId: string,
  idempotencyKey: string,
): void {
  const key = storageKey(tenantId, paymentId);
  const pending = readPendingOnlineRefund(storage, tenantId, paymentId);
  if (pending?.idempotencyKey === idempotencyKey) storage.removeItem(key);
}

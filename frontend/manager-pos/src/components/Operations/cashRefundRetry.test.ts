import { describe, expect, it } from "vitest";
import {
  beginOrResumeCashRefund,
  readPendingCashRefund,
  resolveCashRefund,
  type CashRefundStorage,
} from "./cashRefundRetry";

class MemoryStorage implements CashRefundStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("cash refund retries", () => {
  it("restores the exact request and reuses its key", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeCashRefund(
      storage,
      "hotel-1",
      "shift-1",
      "payment-1",
      { amount: 45, reason: " Duplicate cash charge " },
      () => "cash-refund-1",
    );
    const retry = beginOrResumeCashRefund(
      storage,
      "hotel-1",
      "shift-1",
      "payment-1",
      { amount: 45, reason: "Duplicate cash charge" },
      () => "cash-refund-2",
    );

    expect(retry).toEqual({
      amount: 45,
      reason: "Duplicate cash charge",
      idempotencyKey: "cash-refund-1",
    });
    expect(readPendingCashRefund(storage, "hotel-1", "shift-1", "payment-1")).toEqual(first);
  });

  it("prevents a changed request and clears only the confirmed attempt", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeCashRefund(
      storage,
      "hotel-1",
      "shift-1",
      "payment-1",
      { amount: 45, reason: "Duplicate cash charge" },
      () => "cash-refund-1",
    );

    expect(() => beginOrResumeCashRefund(
      storage,
      "hotel-1",
      "shift-1",
      "payment-1",
      { amount: 50, reason: "Duplicate cash charge" },
      () => "cash-refund-2",
    )).toThrow(/same amount and reason/);

    resolveCashRefund(storage, "hotel-1", "shift-1", "payment-1", first.idempotencyKey);
    expect(readPendingCashRefund(storage, "hotel-1", "shift-1", "payment-1")).toBeNull();
  });
});

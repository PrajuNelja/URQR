import { describe, expect, it } from "vitest";
import {
  beginOrResumeOnlineRefund,
  readPendingOnlineRefund,
  resolveOnlineRefund,
  type OnlineRefundStorage,
} from "./onlineRefundRetry";

class MemoryStorage implements OnlineRefundStorage {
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

describe("online refund retries", () => {
  it("restores the exact refund payload and reuses its idempotency key", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 120.5, reason: " Customer changed plans " },
      () => "refund-key-1",
    );
    const retry = beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 120.5, reason: "Customer changed plans" },
      () => "refund-key-2",
    );

    expect(retry).toEqual({
      amount: 120.5,
      reason: "Customer changed plans",
      idempotencyKey: "refund-key-1",
    });
    expect(readPendingOnlineRefund(storage, "hotel-1", "payment-1")).toEqual(first);
  });

  it("blocks changing the amount or reason while the outcome is uncertain", () => {
    const storage = new MemoryStorage();
    beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 120.5, reason: "Customer changed plans" },
      () => "refund-key-1",
    );

    expect(() => beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 100, reason: "Customer changed plans" },
      () => "refund-key-2",
    )).toThrow(/same amount and reason/);
  });

  it("allows a new refund key only after the previous result is confirmed", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 120.5, reason: "Customer changed plans" },
      () => "refund-key-1",
    );
    resolveOnlineRefund(storage, "hotel-1", "payment-1", first.idempotencyKey);

    const next = beginOrResumeOnlineRefund(
      storage,
      "hotel-1",
      "payment-1",
      { amount: 120.5, reason: "Customer changed plans" },
      () => "refund-key-2",
    );

    expect(next.idempotencyKey).toBe("refund-key-2");
  });
});

import { describe, expect, it } from "vitest";
import {
  beginOrResumeCashMovement,
  readPendingCashMovement,
  resolveCashMovement,
  type CashMovementStorage,
} from "./cashMovementRetry";

class MemoryStorage implements CashMovementStorage {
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

describe("cash movement retries", () => {
  it("reuses the key and restores the exact pending movement", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_IN", amount: 100, reason: " float correction " },
      () => "movement-key-1",
    );
    const retry = beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_IN", amount: 100, reason: "float correction" },
      () => "movement-key-2",
    );

    expect(retry).toEqual({
      type: "PAID_IN",
      amount: 100,
      reason: "float correction",
      idempotencyKey: "movement-key-1",
    });
    expect(readPendingCashMovement(storage, "hotel-1", "shift-1")).toEqual(first);
  });

  it("blocks a changed movement while the previous result is uncertain", () => {
    const storage = new MemoryStorage();
    beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_IN", amount: 100, reason: "float correction" },
      () => "movement-key-1",
    );

    expect(() => beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_OUT", amount: 40, reason: "supplier" },
      () => "movement-key-2",
    )).toThrow(/same type, amount, and reason/);
  });

  it("starts a new movement only after the previous one is confirmed", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_IN", amount: 100, reason: "float correction" },
      () => "movement-key-1",
    );
    resolveCashMovement(storage, "hotel-1", "shift-1", first.idempotencyKey);

    const next = beginOrResumeCashMovement(
      storage,
      "hotel-1",
      "shift-1",
      { type: "PAID_IN", amount: 100, reason: "float correction" },
      () => "movement-key-2",
    );

    expect(next.idempotencyKey).toBe("movement-key-2");
  });
});

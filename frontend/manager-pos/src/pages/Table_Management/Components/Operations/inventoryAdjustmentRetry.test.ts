import { describe, expect, it } from "vitest";
import {
  beginOrResumeInventoryAdjustment,
  readPendingInventoryAdjustment,
  resolveInventoryAdjustment,
  type InventoryAdjustmentStorage,
} from "./inventoryAdjustmentRetry";

class MemoryStorage implements InventoryAdjustmentStorage {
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

describe("inventory adjustment retries", () => {
  it("reuses the same key after an unconfirmed request and restores its form", () => {
    const storage = new MemoryStorage();
    const input = { quantityDelta: 12.5, reason: " delivery received " };
    const first = beginOrResumeInventoryAdjustment(storage, "hotel-1", "flour", input, () => "key-1");
    const retry = beginOrResumeInventoryAdjustment(storage, "hotel-1", "flour", {
      quantityDelta: 12.5,
      reason: "delivery received",
    }, () => "key-2");

    expect(retry).toEqual({ quantityDelta: 12.5, reason: "delivery received", idempotencyKey: "key-1" });
    expect(readPendingInventoryAdjustment(storage, "hotel-1", "flour")).toEqual(first);
  });

  it("blocks a different adjustment until the uncertain one is resolved", () => {
    const storage = new MemoryStorage();
    beginOrResumeInventoryAdjustment(
      storage,
      "hotel-1",
      "flour",
      { quantityDelta: 12.5, reason: "delivery received" },
      () => "key-1",
    );

    expect(() => beginOrResumeInventoryAdjustment(
      storage,
      "hotel-1",
      "flour",
      { quantityDelta: 8, reason: "second delivery" },
      () => "key-2",
    )).toThrow(/same quantity and reason/);
  });

  it("creates a new key only after the prior adjustment is confirmed", () => {
    const storage = new MemoryStorage();
    const first = beginOrResumeInventoryAdjustment(
      storage,
      "hotel-1",
      "flour",
      { quantityDelta: 12.5, reason: "delivery received" },
      () => "key-1",
    );
    resolveInventoryAdjustment(storage, "hotel-1", "flour", first.idempotencyKey);

    const next = beginOrResumeInventoryAdjustment(
      storage,
      "hotel-1",
      "flour",
      { quantityDelta: 12.5, reason: "delivery received" },
      () => "key-2",
    );

    expect(next.idempotencyKey).toBe("key-2");
  });
});

import { describe, expect, it } from "vitest";
import { parsePublicOrderPublication } from "../lib/publicRealtimeClient";

describe("parsePublicOrderPublication", () => {
  it("parses per-item kitchen status events without changing the order status", () => {
    expect(
      parsePublicOrderPublication(
        {
          orderId: "order-1",
          itemId: "item-2",
          status: "READY",
          updatedAt: "2026-12-14T10:00:00Z",
        },
        "fallback-order",
      ),
    ).toEqual({
      orderId: "order-1",
      itemId: "item-2",
      itemKitchenStatus: "READY",
      updatedAt: "2026-12-14T10:00:00Z",
    });
  });

  it("continues to parse order-level kitchen status events", () => {
    expect(
      parsePublicOrderPublication(
        { orderId: "order-1", kitchenStatus: "PREPARING" },
        "fallback-order",
      ),
    ).toEqual({ orderId: "order-1", kitchenStatus: "PREPARING" });
  });
});

import { describe, expect, it } from "vitest";
import {
  CreatePublicOrderRequestSchema,
  CreatePublicOrderResponseSchema,
  PublicMenuResponseSchema,
  PublicOrderStatusSchema,
  PublicOrderTrackingResponseSchema,
  PublicRealtimeTokenRequestSchema,
  PublicRealtimeTokenResponseSchema,
} from "@urqr/types";

describe("customer.schema.ts (@urqr/types)", () => {
  it("validates public menu response contract in paise", () => {
    const parsed = PublicMenuResponseSchema.parse({
      hotelName: "Grand Horizon",
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      tableLabel: "Table 4",
      categories: [{ id: "cat-1", name: "Starters", sortOrder: 1 }],
      items: [
        {
          id: "MENU-1",
          categoryId: "cat-1",
          name: "Masala Dosa",
          pricePaise: 14000,
          cgstRate: 2.5,
          sgstRate: 2.5,
          available: true,
          veg: true,
          description: "Crispy dosa with chutneys",
        },
      ],
    });

    expect(parsed.items[0].pricePaise).toBe(14000);
    expect(parsed.items[0].veg).toBe(true);
  });

  it("enforces strict order request and response contracts", () => {
    const req = CreatePublicOrderRequestSchema.parse({
      items: [
        {
          menuItemId: "MENU-1",
          quantity: 2,
          notes: "Less spicy",
          addons: ["Extra Ghee"],
        },
      ],
      customerName: "Aarav",
      customerPhone: "+91 9876543210",
    });
    expect(req.items[0].quantity).toBe(2);

    expect(
      CreatePublicOrderRequestSchema.safeParse({
        items: [],
      }).success,
    ).toBe(false);

    expect(
      CreatePublicOrderRequestSchema.safeParse({
        items: [{ menuItemId: "MENU-1", quantity: 1 }],
        unexpectedField: true,
      }).success,
    ).toBe(false);

    const res = CreatePublicOrderResponseSchema.parse({
      orderId: "ORD-1",
      orderNumber: "QR-0001",
      trackingToken: "trk_abc",
      kitchenStatus: "QUEUED",
      subtotalPaise: 28000,
      taxPaise: 1400,
      totalPaise: 29400,
      createdAt: "2026-12-08T10:00:00Z",
    });
    expect(res.kitchenStatus).toBe("QUEUED");
  });

  it("accepts all 5 sanitized tracking statuses and rejects invalid statuses", () => {
    for (const status of [
      "QUEUED",
      "PREPARING",
      "READY",
      "SERVED",
      "CANCELLED",
    ]) {
      expect(PublicOrderStatusSchema.parse(status)).toBe(status);
    }

    expect(PublicOrderStatusSchema.safeParse("PAID").success).toBe(false);

    const tracked = PublicOrderTrackingResponseSchema.parse({
      orderId: "ORD-1",
      orderNumber: "QR-0001",
      kitchenStatus: "PREPARING",
      items: [
        {
          id: null,
          menuItemId: "MENU-1",
          name: "Masala Dosa",
          quantity: 2,
          unitPricePaise: 14000,
          lineTotalPaise: 28000,
        },
      ],
      subtotalPaise: 28000,
      taxPaise: 1400,
      totalPaise: 29400,
      createdAt: "2026-12-08T10:00:00Z",
    });

    expect(tracked.items[0].id).toBeUndefined();
  });

  it("enforces scoped Centrifugo channel hotel:{hotelId}:order:{orderId}", () => {
    expect(
      PublicRealtimeTokenRequestSchema.parse({
        orderId: "ORD-1",
        trackingToken: "trk_1",
      }),
    ).toEqual({ orderId: "ORD-1", trackingToken: "trk_1" });

    expect(
      PublicRealtimeTokenResponseSchema.parse({
        connectionToken: "conn-jwt",
        subscriptionToken: "sub-jwt",
        channel: "hotel:HTLGRA0001:order:ORD-1",
        expiresAt: "2026-12-08T10:05:00Z",
      }).channel,
    ).toBe("hotel:HTLGRA0001:order:ORD-1");

    expect(
      PublicRealtimeTokenResponseSchema.safeParse({
        connectionToken: "conn-jwt",
        subscriptionToken: "sub-jwt",
        channel: "hotel:HTLGRA0001:orders",
        expiresAt: "2026-12-08T10:05:00Z",
      }).success,
    ).toBe(false);
  });
});

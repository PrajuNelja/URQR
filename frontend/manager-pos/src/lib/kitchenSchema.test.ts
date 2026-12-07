import { describe, expect, it } from "vitest";
import {
  KitchenOrderTicketSchema,
  KitchenStatusSchema,
  UpdateKitchenStatusSchema,
} from "@urqr/types";

describe("Phase 2 Day 1: Kitchen Zod Contracts (@urqr/types)", () => {
  it("accepts all four kitchen_status workflow states and rejects Phase 1 OrderStatus values", () => {
    for (const status of ["QUEUED", "PREPARING", "READY", "SERVED"]) {
      expect(KitchenStatusSchema.parse(status)).toBe(status);
    }

    expect(KitchenStatusSchema.safeParse("OPEN").success).toBe(false);
    expect(KitchenStatusSchema.safeParse("COMPLETED").success).toBe(false);
    expect(KitchenStatusSchema.safeParse("CANCELLED").success).toBe(false);
  });

  it("parses a KitchenOrderTicketDto payload with items and timestamps", () => {
    const ticket = {
      id: "ORDGRA202612070001",
      orderNumber: "ORD-0001",
      kitchenStatus: "QUEUED",
      status: "OPEN",
      tableNumber: "T-04",
      notes: "Less spicy",
      items: [
        {
          id: "ITMGRA202612070001",
          menuItemId: "MENUGRA0001",
          name: "Masala Dosa",
          quantity: 2,
          notes: "Extra chutney",
        },
      ],
      createdAt: "2026-12-07T05:10:00Z",
      updatedAt: "2026-12-07T05:10:00Z",
      kitchenUpdatedAt: null,
      createdBy: "CSHGRA01",
    };

    expect(KitchenOrderTicketSchema.parse(ticket)).toEqual(ticket);
  });

  it("rejects non-positive quantities on KitchenOrderTicketSchema and allows nullable optional fields", () => {
    expect(
      KitchenOrderTicketSchema.parse({
        id: "ORD-1",
        orderNumber: "ORD-0001",
        kitchenStatus: "QUEUED",
        status: null,
        tableNumber: null,
        notes: null,
        items: [],
        createdAt: "2026-12-07T05:10:00Z",
        updatedAt: null,
        kitchenUpdatedAt: null,
        createdBy: null,
      }).id,
    ).toBe("ORD-1");

    expect(
      KitchenOrderTicketSchema.safeParse({
        id: "ORD-1",
        orderNumber: "ORD-0001",
        kitchenStatus: "QUEUED",
        items: [{ name: "Masala Dosa", quantity: 0 }],
        createdAt: "2026-12-07T05:10:00Z",
      }).success,
    ).toBe(false);
  });

  it("validates strict UpdateKitchenStatusSchema payloads", () => {
    expect(
      UpdateKitchenStatusSchema.parse({ kitchenStatus: "PREPARING" }),
    ).toEqual({ kitchenStatus: "PREPARING" });

    expect(
      UpdateKitchenStatusSchema.safeParse({
        kitchenStatus: "READY",
        status: "COMPLETED",
      }).success,
    ).toBe(false);
  });

  it("supports optional item addons and ticket tableLabel/urgent compatibility fields", () => {
    const kdsTicket = {
      id: "ORDGRA202612070002",
      orderNumber: "ORD-0002",
      kitchenStatus: "PREPARING",
      tableLabel: "Table 4",
      urgent: true,
      items: [
        {
          id: "ITM-1",
          name: "Masala Dosa",
          quantity: 1,
          addons: ["Extra Ghee", "Sambar"],
        },
        {
          name: "Filter Coffee",
          quantity: 2,
          addons: null,
        },
      ],
      createdAt: "2026-12-07T05:12:00Z",
      kitchenUpdatedAt: "2026-12-07T05:14:00Z",
    };

    expect(KitchenOrderTicketSchema.parse(kdsTicket)).toEqual(kdsTicket);

    expect(
      KitchenOrderTicketSchema.parse({
        ...kdsTicket,
        tableLabel: null,
        urgent: false,
      }).tableLabel,
    ).toBeNull();

    expect(
      KitchenOrderTicketSchema.safeParse({
        ...kdsTicket,
        urgent: "yes",
      }).success,
    ).toBe(false);

    expect(
      KitchenOrderTicketSchema.safeParse({
        ...kdsTicket,
        items: [{ name: "Masala Dosa", quantity: 1, addons: [123] }],
      }).success,
    ).toBe(false);
  });
});

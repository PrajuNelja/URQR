import { describe, expect, it } from "vitest";
import { serializeReceiptForBridge } from "./printPayload";

const receipt = {
  orderId: "#DEMO-123",
  date: "25 Nov 2026",
  time: "1:30 pm",
  items: [
    { name: "Coffee", price: 10, quantity: 2 },
    { name: "Cake", price: 5.5, quantity: 1 },
  ],
  subtotal: 25.5,
  taxRate: 5,
  tax: 1.28,
  total: 26.78,
  paymentMethod: "Cash",
  cashCollected: 30,
  change: 3.22,
};

describe("serializeReceiptForBridge", () => {
  it("serializes receipt totals, items, tenant, and split GST for the bridge", () => {
    expect(
      serializeReceiptForBridge(receipt, " tenant-1 ", "  Table 4  "),
    ).toEqual({
      action: "print",
      orderId: "#DEMO-123",
      tenantId: "tenant-1",
      billNumber: "#DEMO-123",
      paymentMode: "Cash",
      timestamp: "25 Nov 2026 1:30 pm",
      notes: "Table 4",
      store: {
        name: "Grand Horizon",
        address: "18 Harbour View Road",
        phone: "+91 98765 43210",
      },
      items: [
        {
          id: "#DEMO-123-1",
          name: "Coffee",
          quantity: 2,
          unitPrice: 10,
          totalPrice: 20,
          taxRate: 5,
        },
        {
          id: "#DEMO-123-2",
          name: "Cake",
          quantity: 1,
          unitPrice: 5.5,
          totalPrice: 5.5,
          taxRate: 5,
        },
      ],
      taxes: {
        cgst: 0.64,
        cgstRate: 2.5,
        sgst: 0.64,
        sgstRate: 2.5,
        totalTax: 1.28,
      },
      totals: { subtotal: 25.5, tax: 1.28, grandTotal: 26.78 },
      rollWidth: 80,
    });
  });

  it("rejects requests without a tenant or receipt items", () => {
    expect(() => serializeReceiptForBridge(receipt, null)).toThrow(
      "authenticated tenant",
    );
    expect(() =>
      serializeReceiptForBridge({ ...receipt, items: [] }, "tenant-1"),
    ).toThrow("without order items");
  });

  it("serializes the verified live receipt without inventing tax rates", () => {
    const liveReceipt = {
      ...receipt,
      backendReceipt: {
        id: "receipt-1",
        receiptNumber: "RCP-123",
        orderId: "order-1",
        createdAt: "2026-11-30T12:00:00Z",
        snapshot: {
          hotelName: "Live Hotel",
          currency: "INR",
          receiptDetails: { address: "Main Road", phone: "12345" },
          orderNumber: "ORD-123",
          items: [
            {
              name: "Coffee",
              price: 10,
              quantity: 2,
              discount: 1,
              cgst: 0.9,
              sgst: 0.9,
              vat: 0,
              lineTotal: 20.8,
            },
          ],
          subtotal: 20,
          discountTotal: 1,
          taxTotal: 1.8,
          grandTotal: 20.8,
          paidAt: "2026-11-30T12:00:00Z",
        },
      },
    };

    expect(serializeReceiptForBridge(liveReceipt, " tenant-1 ")).toMatchObject({
      orderId: "ORD-123",
      tenantId: "tenant-1",
      billNumber: "RCP-123",
      paymentMode: "Cash",
      store: { name: "Live Hotel", address: "Main Road", phone: "12345" },
      items: [{ name: "Coffee", quantity: 2, unitPrice: 10, totalPrice: 20 }],
      taxes: { cgst: 0.9, sgst: 0.9, vat: 0, totalTax: 1.8 },
      totals: { subtotal: 20, discount: 1, tax: 1.8, grandTotal: 20.8 },
    });
    expect(serializeReceiptForBridge(liveReceipt, "tenant-1").taxes).not.toHaveProperty("cgstRate");
  });
});

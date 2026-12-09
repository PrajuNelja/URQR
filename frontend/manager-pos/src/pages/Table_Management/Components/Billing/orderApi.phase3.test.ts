import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordPayment, submitOrder } from "./orderApi";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../../../../lib/apiClient", () => ({ apiClient: { get, post } }));
vi.mock("../../../../lib/bridge/bridgeClient", () => ({
  isTauriRuntime: () => false,
}));

const timestamp = "2026-12-09T06:00:00Z";

describe("orderApi Phase 3 (QR orders, tableCode/orderType & recordPayment)", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it("accepts QR_CUSTOMER order responses with createdBy=null and optional tableCode/orderType on submitOrder", async () => {
    const responseOrder = {
      id: "ord-qr-1",
      orderNumber: "ORD-QR-001",
      status: "COMPLETED",
      paymentStatus: "PAID",
      orderSource: "QR_CUSTOMER",
      tableId: "tbl-1",
      tableCode: "T01",
      kitchenStatus: "QUEUED",
      subtotal: 140,
      discountTotal: 0,
      taxTotal: 7,
      grandTotal: 147,
      createdBy: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      items: [
        {
          id: "line-1",
          menuItemId: "MENU-1",
          name: "Masala Dosa",
          price: 140,
          quantity: 1,
          discount: 0,
          cgst: 3.5,
          sgst: 3.5,
          vat: 0,
          lineTotal: 147,
        },
      ],
    };
    post.mockResolvedValue({ status: 201, data: responseOrder });

    const result = await submitOrder(
      {
        items: [{ menuItemId: "MENU-1", quantity: 1 }],
        payments: [{ method: "CASH", amount: 147 }],
        tableCode: "T01",
        orderType: "DINE_IN",
      },
      { "Idempotency-Key": "idem-pos-t01" },
    );

    expect(post).toHaveBeenCalledWith(
      "/orders",
      expect.objectContaining({ tableCode: "T01", orderType: "DINE_IN" }),
      { headers: { "Idempotency-Key": "idem-pos-t01" } },
    );
    expect(result.order?.createdBy).toBeNull();
    expect(result.order?.orderSource).toBe("QR_CUSTOMER");
    expect(result.order?.tableCode).toBe("T01");
  });

  it("settles an OPEN order via POST /orders/{id}/payments with Idempotency-Key", async () => {
    const paymentView = {
      id: "pay-1",
      orderId: "ord-qr-1",
      method: "UPI",
      amount: 147,
      referenceNo: "UPI-REF-9",
      createdAt: timestamp,
      paymentStatus: "PAID",
      openCashDrawer: false,
    };
    post.mockResolvedValue({ status: 201, data: paymentView });

    const res = await recordPayment(
      "ord-qr-1",
      "UPI",
      "idem-pay-1",
      147,
      "UPI-REF-9",
    );

    expect(res).toEqual(paymentView);
    expect(post).toHaveBeenCalledWith(
      "/orders/ord-qr-1/payments",
      { method: "UPI", amount: 147, referenceNo: "UPI-REF-9" },
      { headers: { "Idempotency-Key": "idem-pay-1" } },
    );
  });

  it("supports 3-arg recordPayment(orderId, method, idempotencyKey) by resolving open order grandTotal", async () => {
    get.mockResolvedValue({
      status: 200,
      data: {
        id: "ord-qr-2",
        orderNumber: "ORD-QR-002",
        status: "OPEN",
        paymentStatus: "UNPAID",
        orderSource: "QR_CUSTOMER",
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 10,
        grandTotal: 210,
        createdBy: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        items: [
          {
            id: "line-1",
            menuItemId: "MENU-1",
            name: "Filter Coffee",
            price: 200,
            quantity: 1,
            discount: 0,
            cgst: 5,
            sgst: 5,
            vat: 0,
            lineTotal: 210,
          },
        ],
      },
    });
    const paymentView = {
      id: "pay-2",
      orderId: "ord-qr-2",
      method: "CASH",
      amount: 210,
      referenceNo: null,
      createdAt: timestamp,
      paymentStatus: "PAID",
      openCashDrawer: true,
    };
    post.mockResolvedValue({ status: 201, data: paymentView });

    const res = await recordPayment("ord-qr-2", "CASH", "idem-pay-3arg");

    expect(get).toHaveBeenCalledWith("/orders/ord-qr-2");
    expect(post).toHaveBeenCalledWith(
      "/orders/ord-qr-2/payments",
      { method: "CASH", amount: 210 },
      { headers: { "Idempotency-Key": "idem-pay-3arg" } },
    );
    expect(res).toEqual(paymentView);
  });
});

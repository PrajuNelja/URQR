import { describe, expect, it, vi } from "vitest";

import {
  printRoutedKot,
  type RoutedKotRequest,
} from "./routedPrintClient";

class FakeSocket extends EventTarget {
  send = vi.fn();
  close = vi.fn();

  open() {
    this.dispatchEvent(new Event("open"));
  }

  reply(data: unknown) {
    this.dispatchEvent(
      new MessageEvent("message", {
        data: JSON.stringify(data),
      }),
    );
  }
}

const request: RoutedKotRequest = {
  action: "print",
  documentType: "kot",
  orderId: "order-101",
  tenantId: "hotel-a",
  printJobId: "kot-101-a",
  printerId: "printer-a",
  stationId: "GRILL",
  store: { name: "QA Restaurant" },
  items: [
    {
      name: "Paneer Tikka",
      quantity: 1,
      unitPrice: 0,
      totalPrice: 0,
    },
  ],
  taxes: { cgst: 0, sgst: 0, totalTax: 0 },
  totals: { subtotal: 0, tax: 0, grandTotal: 0 },
};

const localUrl = "ws://127.0.0.1:9101/ws";

describe("Routed KOT client", () => {
  it("correlates jobs for the same order independently", async () => {
    const a = new FakeSocket();
    const b = new FakeSocket();

    const second = {
      ...request,
      printJobId: "kot-101-b",
      printerId: "printer-b",
      stationId: "BEVERAGES",
      items: [{ ...request.items[0], name: "Lime Soda" }],
    };

    const firstResult = printRoutedKot(request, {
      url: localUrl,
      createSocket: () => a as unknown as WebSocket,
    });

    const secondResult = printRoutedKot(second, {
      url: localUrl,
      createSocket: () => b as unknown as WebSocket,
    });

    a.open();
    b.open();

    expect(JSON.parse(a.send.mock.calls[0][0])).toMatchObject({
      printJobId: "kot-101-a",
      openCashDrawer: false,
    });

    expect(JSON.parse(b.send.mock.calls[0][0])).toMatchObject({
      printJobId: "kot-101-b",
      openCashDrawer: false,
    });

    a.reply({
      ...second,
      success: true,
      status: "ROUTED_SENT",
    });

    b.reply({
      ...second,
      success: true,
      status: "ROUTED_SENT",
    });

    expect(await secondResult).toMatchObject({
      printJobId: "kot-101-b",
    });

    a.reply({
      ...request,
      success: false,
      queued: true,
      status: "ROUTED_PENDING",
    });

    expect(await firstResult).toMatchObject({
      printJobId: "kot-101-a",
      success: false,
      queued: true,
    });
  });

  it("rejects non-local printer destinations", async () => {
    const createSocket = vi.fn();

    await expect(
      printRoutedKot(request, {
        url: "ws://example.com/ws",
        createSocket,
      }),
    ).rejects.toThrow("local bridge");

    expect(createSocket).not.toHaveBeenCalled();
  });

  it("does not treat connection failure as a successful print", async () => {
    const socket = new FakeSocket();

    const result = printRoutedKot(request, {
      url: localUrl,
      createSocket: () => socket as unknown as WebSocket,
    });

    socket.dispatchEvent(new Event("error"));

    await expect(result).rejects.toThrow("connection failed");
  });
});
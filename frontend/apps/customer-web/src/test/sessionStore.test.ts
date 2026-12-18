// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { isValidQrParam, useSessionStore } from "../stores/sessionStore";

describe("customer sessionStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useSessionStore.getState().clearSession();
  });

  it("validates QR path parameters safely", () => {
    expect(isValidQrParam("GRANDHORIZON")).toBe(true);
    expect(isValidQrParam("T-04")).toBe(true);
    expect(isValidQrParam("")).toBe(false);
    expect(isValidQrParam("a")).toBe(false);
    expect(isValidQrParam("../etc")).toBe(false);
  });

  it("stores table session and resets activeOrder only when switching tables", () => {
    const store = useSessionStore.getState();

    expect(
      store.setTableSession({
        hotelCode: "GRANDHORIZON",
        tableCode: "T04",
        hotelName: "Grand Horizon",
        tableLabel: "Table 4",
      }),
    ).toBe(false);

    store.setActiveOrder({
      orderId: "ORD-1",
      orderNumber: "QR-0001",
      trackingToken: "trk_1",
      hotelCode: "GRANDHORIZON",
      tableCode: "T04",
      createdAt: "2026-12-08T10:00:00Z",
    });

    expect(useSessionStore.getState().getTrackingTokenForOrder("ORD-1")).toBe(
      "trk_1",
    );

    // Same table keeps activeOrder
    expect(
      store.setTableSession({ hotelCode: "GRANDHORIZON", tableCode: "T04" }),
    ).toBe(false);
    expect(useSessionStore.getState().activeOrder?.orderId).toBe("ORD-1");

    // Different table clears activeOrder while retaining orderHistory lookup
    expect(
      store.setTableSession({ hotelCode: "GRANDHORIZON", tableCode: "T05" }),
    ).toBe(true);
    expect(useSessionStore.getState().activeOrder).toBeNull();
    expect(useSessionStore.getState().getTrackingTokenForOrder("ORD-1")).toBe(
      "trk_1",
    );
  });

  it("preserves activeOrder and orderHistory on chair page refresh even when chairCode starts null", () => {
    const store = useSessionStore.getState();
    store.setChairSession({ chairCode: "GRHA2", qrToken: "secret-2" });
    store.setActiveOrder({
      orderId: "ORD-CHAIR-1",
      orderNumber: "ORD-C1",
      trackingToken: "trk_chair_1",
      hotelCode: "CHAIR",
      tableCode: "GRHA2",
      createdAt: "2026-12-18T10:00:00Z",
    });

    // Simulate reload where chairCode might initially be null before route sync runs
    useSessionStore.setState({ chairCode: null });
    expect(
      useSessionStore.getState().setChairSession({ chairCode: "GRHA2", qrToken: "secret-2" }),
    ).toBe(false);
    expect(useSessionStore.getState().activeOrder?.orderId).toBe("ORD-CHAIR-1");
    expect(useSessionStore.getState().chairCode).toBe("GRHA2");
    expect(useSessionStore.getState().qrToken).toBe("secret-2");
  });
});

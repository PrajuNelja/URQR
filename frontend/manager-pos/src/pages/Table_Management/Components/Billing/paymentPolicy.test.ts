
import { describe, expect, it } from "vitest";

import {
  canBufferPayment,
  normalizePaymentReference,
  shouldOpenCashDrawer,
  toOrderPaymentMethod,
} from "./paymentPolicy";

describe("Day 8 Billing payment policy", () => {
  // TEST 1–3: Payment method mapping

  it.each([
    ["Cash", "CASH"],
    ["UPI", "UPI"],
    ["Card", "CARD"],
  ] as const)(
    "maps %s to %s",
    (uiMethod, apiMethod) => {
      expect(
        toOrderPaymentMethod(uiMethod)
      ).toBe(apiMethod);
    }
  );

  // TEST 4–6: Offline payment policy

  it.each([
    ["Cash", true],
    ["UPI", false],
    ["Card", false],
  ] as const)(
    "allows offline buffering for %s: %s",
    (method, allowed) => {
      expect(
        canBufferPayment(method)
      ).toBe(allowed);
    }
  );

  // TEST 7–10: Cash drawer policy

  it.each([
    ["Cash", true],
    ["UPI", false],
    ["Card", false],
    ["unknown", false],
  ] as const)(
    "drawer signal for %s: %s",
    (method, expected) => {
      expect(
        shouldOpenCashDrawer(method)
      ).toBe(expected);
    }
  );

  // TEST 11: Optional payment reference

  it("normalizes optional references", () => {
    expect(
      normalizePaymentReference()
    ).toBeUndefined();

    expect(
      normalizePaymentReference("  ")
    ).toBeUndefined();

    expect(
      normalizePaymentReference("  TXN-42  ")
    ).toBe("TXN-42");
  });

  // TEST 12: Invalid payment reference

  it("rejects references above the documented limit", () => {
    expect(() =>
      normalizePaymentReference(
        "x".repeat(121)
      )
    ).toThrow();
  });
});

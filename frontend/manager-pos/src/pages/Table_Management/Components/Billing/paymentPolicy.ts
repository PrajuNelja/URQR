import type { PaymentMethod } from "../../Types/billing.types";
import type { OrderPayload } from "./orderApi";

export function toOrderPaymentMethod(method: PaymentMethod): OrderPayload["payments"][number]["method"] {
  switch (method) {
    case "Cash": return "CASH";
    case "UPI": return "UPI";
    case "Card": return "CARD";
    default: throw new Error("Unsupported payment method.");
  }
}

export function canBufferPayment(method: PaymentMethod): boolean {
  return method === "Cash";
}

export function shouldOpenCashDrawer(method: string): boolean {
  return method === "Cash";
}

export function normalizePaymentReference(reference?: string): string | undefined {
  if (reference === undefined) return undefined;
  if (typeof reference !== "string" || reference.length > 120) {
    throw new Error("Payment reference must be at most 120 characters.");
  }
  return reference.trim() || undefined;
}

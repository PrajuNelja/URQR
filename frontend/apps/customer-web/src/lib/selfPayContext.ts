import type { DetectedCardNetwork } from "./cardValidation";
import { CustomerApiError, isCustomerApiError } from "./customerApi";

export type SelfPayMethod = "UPI" | "CARD";

export type PaymentFailureCode =
  | "NETWORK_ERROR"
  | "GATEWAY_TIMEOUT"
  | "BANK_DECLINED"
  | "INSUFFICIENT_FUNDS"
  | "AUTH_FAILED"
  | "GATEWAY_ERROR"
  | "RATE_LIMITED"
  | "ORDER_CONFLICT";

export interface PaymentFailureDetails {
  code: PaymentFailureCode;
  title: string;
  description: string;
  suggestion: string;
  method: SelfPayMethod;
  intentId: string | null;
  amountPaise: number;
  occurredAtIso: string;
}

export interface DummyCardPreview {
  holderName: string;
  maskedLast4: string;
  brand: DetectedCardNetwork;
  expiry: string;
}

export interface SelfPayDraft {
  orderId: string;
  intentId: string;
  method: SelfPayMethod;
  amountPaise: number;
  currency: string;
  isGrouped: boolean;
  orderIds: string[];
  orderNumbersText: string;
  hotelName: string;
  displayTable: string;
  upiUri: string | null;
  paymentUrl: string | null;
  cardPreview?: DummyCardPreview;
  createdAtIso: string;
  isSplitShare?: boolean;
  splitMode?: "FULL" | "EQUAL" | "ITEM_UNIT" | "CUSTOM";
  shareIndex?: number;
  totalShares?: number;
  chairCode?: string;
  qrToken?: string;
  splitJoinToken?: string;
  expiresAtIso?: string;
  splitUnits?: Array<{ orderItemId: string; unitIndex: number }>;
  loyaltyAppliedPaise?: number;
  payAllRemaining?: boolean;
}

const draftsByOrderId = new Map<string, SelfPayDraft>();
const cardPreviewByOrderId = new Map<string, DummyCardPreview>();
const failuresByOrderId = new Map<string, PaymentFailureDetails>();

export function saveSelfPayDraft(draft: SelfPayDraft): void {
  draftsByOrderId.set(draft.orderId, draft);
}

export function getSelfPayDraft(orderId: string): SelfPayDraft | null {
  return draftsByOrderId.get(orderId) ?? null;
}

export function clearSelfPayDraft(orderId: string): void {
  draftsByOrderId.delete(orderId);
}

export function saveDummyCardPreview(orderId: string, preview: DummyCardPreview): void {
  cardPreviewByOrderId.set(orderId, preview);
}

export function getDummyCardPreview(orderId: string): DummyCardPreview | null {
  return cardPreviewByOrderId.get(orderId) ?? null;
}

export function clearDummyCardPreview(orderId: string): void {
  cardPreviewByOrderId.delete(orderId);
}

export function savePaymentFailure(orderId: string, details: PaymentFailureDetails): void {
  failuresByOrderId.set(orderId, details);
}

export function getPaymentFailure(orderId: string): PaymentFailureDetails | null {
  return failuresByOrderId.get(orderId) ?? null;
}

export function clearPaymentFailure(orderId: string): void {
  failuresByOrderId.delete(orderId);
}

export function resolveScannableUpiUri(params: {
  rawUrl?: string | null;
  hotelName?: string | null;
  amountPaise: number;
  intentId: string;
  orderNumbersText?: string;
}): string {
  const cleanRaw = params.rawUrl?.trim();
  if (cleanRaw && cleanRaw.startsWith("upi://")) {
    return cleanRaw;
  }
  const rupees = (Math.max(0, params.amountPaise) / 100).toFixed(2);
  const merchant = params.hotelName?.trim() || "URQR";
  const note = params.orderNumbersText?.trim()
    ? `Bill ${params.orderNumbersText.trim()}`
    : `Bill ${params.intentId}`;
  return `upi://pay?pa=urqr@upi&pn=${encodeURIComponent(merchant)}&tr=${encodeURIComponent(params.intentId)}&tn=${encodeURIComponent(note)}&am=${rupees}&cu=INR`;
}

export const FAILURE_PRESETS: Record<
  PaymentFailureCode,
  { title: string; description: string; suggestion: string }
> = {
  NETWORK_ERROR: {
    title: "Network Connection Error",
    description:
      "We lost connection to the payment gateway before confirmation. Your money was NOT debited.",
    suggestion:
      "Retry once signal stabilizes, or tap Pay Cash to Waiter to settle directly at your chair.",
  },
  GATEWAY_TIMEOUT: {
    title: "Payment Session Timed Out",
    description:
      "Approval was not received from your bank or UPI app within the time window.",
    suggestion:
      "Start a fresh payment attempt or hand over Cash/Card to your waiter.",
  },
  BANK_DECLINED: {
    title: "Transaction Declined by Bank",
    description:
      "Your bank or card issuer declined this payment request. No funds were charged.",
    suggestion:
      "Try a different UPI ID/card, switch payment method, or pay directly via your waiter.",
  },
  INSUFFICIENT_FUNDS: {
    title: "Insufficient Account Balance",
    description:
      "The selected bank account or card reported insufficient balance for this bill amount.",
    suggestion:
      "Use another payment account/card or split & settle via your waiter.",
  },
  AUTH_FAILED: {
    title: "UPI PIN / 3DS Verification Failed",
    description:
      "The entered dummy UPI PIN or 3D Secure OTP could not be verified.",
    suggestion:
      "Retry verification carefully or switch to Pay via Waiter.",
  },
  GATEWAY_ERROR: {
    title: "Payment Gateway Temporarily Busy",
    description:
      "The online checkout provider returned a temporary error while processing your request.",
    suggestion:
      "Retry in a few seconds or call your waiter to pay via Cash, UPI, or Card.",
  },
  RATE_LIMITED: {
    title: "Too Many Payment Attempts",
    description:
      "Multiple payment requests were sent quickly. Please wait a brief moment.",
    suggestion:
      "Wait 10–15 seconds before retrying or ask your waiter to settle your bill.",
  },
  ORDER_CONFLICT: {
    title: "Chair Bill Changed or Needs Serving",
    description:
      "New items were added or order status changed at your chair while checking out.",
    suggestion:
      "Return to Bill & Tax Breakdown to review updated items, or request your waiter.",
  },
};

export function buildFailureDetails(params: {
  code: PaymentFailureCode;
  method: SelfPayMethod;
  intentId?: string | null;
  amountPaise: number;
  customMessage?: string;
}): PaymentFailureDetails {
  const preset = FAILURE_PRESETS[params.code];
  return {
    code: params.code,
    title: preset.title,
    description: params.customMessage?.trim() || preset.description,
    suggestion: preset.suggestion,
    method: params.method,
    intentId: params.intentId ?? null,
    amountPaise: params.amountPaise,
    occurredAtIso: new Date().toISOString(),
  };
}

export function classifyApiFailure(
  error: unknown,
  method: SelfPayMethod,
  amountPaise: number,
  intentId?: string | null,
): PaymentFailureDetails {
  if (isCustomerApiError(error)) {
    if (error.code === "NETWORK_ERROR") {
      return buildFailureDetails({
        code: "NETWORK_ERROR",
        method,
        intentId,
        amountPaise,
        customMessage: error.message,
      });
    }
    if (error.status === 429 || error.code === "RATE_LIMITED") {
      return buildFailureDetails({
        code: "RATE_LIMITED",
        method,
        intentId,
        amountPaise,
        customMessage: error.message,
      });
    }
    if (error.status === 409 || error.code === "CONFLICT") {
      return buildFailureDetails({
        code: "ORDER_CONFLICT",
        method,
        intentId,
        amountPaise,
        customMessage: error.message,
      });
    }
    if (error.status === 504 || /timeout/i.test(error.message)) {
      return buildFailureDetails({
        code: "GATEWAY_TIMEOUT",
        method,
        intentId,
        amountPaise,
        customMessage: error.message,
      });
    }
    return buildFailureDetails({
      code: "GATEWAY_ERROR",
      method,
      intentId,
      amountPaise,
      customMessage: error.message,
    });
  }

  const rawMsg =
    error instanceof Error && error.message
      ? error.message
      : "Unexpected payment error occurred.";
  const inferredCode: PaymentFailureCode = /network|offline|timeout/i.test(rawMsg)
    ? "NETWORK_ERROR"
    : "GATEWAY_ERROR";
  return buildFailureDetails({
    code: inferredCode,
    method,
    intentId,
    amountPaise,
    customMessage: rawMsg,
  });
}

export function isSandboxPlaceholderUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.startsWith("https://checkout.test.invalid/") ||
    url.startsWith("https://checkout.example.com/")
  );
}

export function getSelfPayCardValidationError(error: unknown): string {
  if (error instanceof CustomerApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Card payment could not be completed.";
}

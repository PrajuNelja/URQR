export type WaiterCardNetwork = "Visa" | "Mastercard" | "RuPay";

export const WAITER_CARD_NETWORKS: ReadonlyArray<WaiterCardNetwork> = [
  "Visa",
  "Mastercard",
  "RuPay",
];

export interface WaiterCardFormDetails {
  network: WaiterCardNetwork;
  holderName: string;
  cardNumber: string;
  expiry: string;
  authCode: string;
}

export function createEmptyWaiterCardDetails(): WaiterCardFormDetails {
  return {
    network: "Visa",
    holderName: "",
    cardNumber: "",
    expiry: "",
    authCode: "",
  };
}

export function extractWaiterCardDigits(value: string, maxLength = 16): string {
  return value.replace(/\D/g, "").slice(0, maxLength);
}

export function formatWaiterCardNumberGroups(value: string): string {
  const digits = extractWaiterCardDigits(value, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

export function maskWaiterCardNumberDisplay(value: string): string {
  const digits = extractWaiterCardDigits(value, 16);
  if (digits.length <= 4) {
    return digits;
  }
  return `•••• •••• •••• ${digits.slice(-4)}`;
}

export function detectWaiterCardNetwork(
  value: string,
): WaiterCardNetwork | null {
  const digits = extractWaiterCardDigits(value, 16);
  if (!digits) return null;
  if (digits.startsWith("4")) return "Visa";
  const firstTwo = Number(digits.slice(0, 2));
  const firstFour = Number(digits.slice(0, 4));
  if (
    (digits.length >= 2 && firstTwo >= 51 && firstTwo <= 55) ||
    (digits.length >= 4 && firstFour >= 2221 && firstFour <= 2720)
  ) {
    return "Mastercard";
  }
  if (
    digits.startsWith("60") ||
    digits.startsWith("65") ||
    digits.startsWith("81") ||
    digits.startsWith("82") ||
    digits.startsWith("508")
  ) {
    return "RuPay";
  }
  return null;
}

export function formatWaiterCardExpiry(value: string): string {
  const digits = extractWaiterCardDigits(value, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}`;
}

export function sanitizeWaiterCardAuthCode(value: string): string {
  return value
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12);
}

/**
 * Softly validates Waiter-side Card Entry fields before recording payment.
 */
export function validateWaiterCardDetails(
  details: WaiterCardFormDetails,
): string | null {
  if (details.holderName.trim().length < 2) {
    return "Enter the cardholder full name before confirming Card payment.";
  }
  const digits = extractWaiterCardDigits(details.cardNumber, 16);
  if (digits.length < 13 || digits.length > 16) {
    return "Enter a valid 16-digit card number before confirming Card payment.";
  }
  const expiryDigits = extractWaiterCardDigits(details.expiry, 4);
  if (expiryDigits.length !== 4) {
    return "Enter a valid expiry date in MM/YY format.";
  }
  const month = Number(expiryDigits.slice(0, 2));
  if (month < 1 || month > 12) {
    return "Card expiry month must be between 01 and 12.";
  }
  const cleanAuth = sanitizeWaiterCardAuthCode(details.authCode);
  if (cleanAuth.length < 4) {
    return "Enter the approval / auth code (at least 4 characters) after verifying the card.";
  }
  return null;
}

/**
 * Builds a sanitized PCI-safe payment reference matching backend `^[A-Za-z0-9_-]+$` (<=120 chars).
 * Only sends Card network, last 4 digits, and approval code — never full PAN or expiry.
 */
export function buildSanitizedCardPaymentRef(
  details: WaiterCardFormDetails,
): string {
  const digits = extractWaiterCardDigits(details.cardNumber, 16);
  const last4 = digits.slice(-4) || "0000";
  const net = details.network.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const auth = sanitizeWaiterCardAuthCode(details.authCode) || "APPROVED";
  return `CARD-${net}-${last4}-${auth}`.slice(0, 120);
}

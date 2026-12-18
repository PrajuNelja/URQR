export type DetectedCardNetwork = "Visa" | "Mastercard" | "RuPay" | "Card";

export interface SelfPayCardFormState {
  holderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
}

export function extractCardDigits(value: string, maxLength = 19): string {
  return value.replace(/\D/g, "").slice(0, maxLength);
}

/**
 * Formats a raw card input into clean 4-digit groups without mutating in-memory
 * security boundaries or persisting values.
 */
export function formatCardNumberGroups(value: string): string {
  const digits = extractCardDigits(value, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

/**
 * Formats expiry digits into standard MM/YY with auto-slash after two digits.
 */
export function formatCardExpiryInput(value: string): string {
  const digits = extractCardDigits(value, 4);
  if (digits.length <= 2) {
    return digits;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}`;
}

export function sanitizeCardCvvInput(value: string): string {
  return extractCardDigits(value, 4);
}

export function detectCardNetwork(value: string): DetectedCardNetwork {
  const digits = extractCardDigits(value, 16);
  if (!digits) return "Card";
  if (digits.startsWith("4")) return "Visa";

  const firstTwo = Number(digits.slice(0, 2));
  const firstFour = Number(digits.slice(0, 4));
  const firstSix = Number(digits.slice(0, 6));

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
    digits.startsWith("508") ||
    (digits.length >= 6 && firstSix >= 652150 && firstSix <= 652899)
  ) {
    return "RuPay";
  }

  return "Card";
}

/**
 * Validates cardholder fields gently (soft amber prompt) before launching the gateway intent.
 */
export function validateCardFormFields(
  fields: SelfPayCardFormState,
): string | null {
  const holder = fields.holderName.trim();
  const digits = extractCardDigits(fields.cardNumber, 16);
  const expiryDigits = extractCardDigits(fields.expiry, 4);
  const cvvDigits = extractCardDigits(fields.cvv, 4);

  if (holder.length < 2) {
    return "Please enter the cardholder name as shown on your card.";
  }
  if (digits.length < 13 || digits.length > 16) {
    return "Please enter a valid 16-digit card number before continuing.";
  }
  if (expiryDigits.length !== 4) {
    return "Please enter a valid card expiry date in MM/YY format.";
  }
  const expMonth = Number(expiryDigits.slice(0, 2));
  if (expMonth < 1 || expMonth > 12) {
    return "Expiry month must be between 01 and 12.";
  }
  if (cvvDigits.length < 3 || cvvDigits.length > 4) {
    return "Please enter the 3 or 4-digit CVV / CVC security code.";
  }
  return null;
}

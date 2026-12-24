export function formatReceiptOrderType(
  orderTypeLabel?: string,
  chairCode?: string,
): string {
  const normalized = orderTypeLabel?.trim().toLowerCase() ?? "";
  if (normalized === "takeaway" || normalized === "parcel") {
    return "Takeaway";
  }
  const baseLabel = orderTypeLabel?.trim() || "Dine In";
  const cleanChair = chairCode?.trim();
  if (!cleanChair) return baseLabel;
  const chairDisplay = /^chair\b/i.test(cleanChair)
    ? cleanChair
    : `Chair ${cleanChair}`;
  return `${baseLabel} · ${chairDisplay}`;
}

export function formatReceiptOrderNumberToken(orderNo: string): string {
  const trimmed = orderNo.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

export interface ReceiptBarcodeInput {
  hotelName: string;
  gstin?: string;
  billNumber: string;
  receiptNumber?: string;
  orderId: string;
  orderType?: string;
  date: string;
  time: string;
  paymentMethod: string;
  paymentStatus?: string;
  settledBy?: string;
  items: Array<{ name: string; quantity: number; unitPrice?: number; lineTotal: number }>;
  subtotal: number;
  cgst?: number;
  sgst?: number;
  vat?: number;
  tax?: number;
  discount?: number;
  total: number;
  currency?: string;
}

export function buildReceiptBarcodePayload(input: ReceiptBarcodeInput): string {
  const money = (amount: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency:
        input.currency && /^[A-Z]{3}$/.test(input.currency)
          ? input.currency
          : "INR",
    }).format(amount);

  const lines = [
    `Hotel: ${input.hotelName}`,
  ];
  if (input.gstin?.trim()) {
    lines.push(`GSTIN: ${input.gstin.trim()}`);
  }
  lines.push("--------------------------------");
  lines.push(`Bill: ${input.billNumber}`);
  lines.push(`Order: ${input.orderId}`);
  if (input.orderType?.trim()) {
    lines.push(`Type: ${input.orderType.trim()}`);
  }
  lines.push(`Date: ${input.date} ${input.time}`);
  lines.push("--------------------------------");
  input.items.forEach((item, index) => {
    const unit =
      typeof item.unitPrice === "number"
        ? item.unitPrice
        : item.quantity > 0
          ? item.lineTotal / item.quantity
          : item.lineTotal;
    lines.push(
      `${index + 1}. ${item.name} x${item.quantity} (${money(unit)} ea) = ${money(item.lineTotal)}`
    );
  });
  lines.push("--------------------------------");
  lines.push(`Subtotal: ${money(input.subtotal)}`);
  if (input.discount !== undefined && input.discount > 0) {
    lines.push(`Discount: -${money(input.discount)}`);
  }
  if (input.cgst !== undefined && input.cgst > 0) {
    lines.push(`CGST: ${money(input.cgst)}`);
  }
  if (input.sgst !== undefined && input.sgst > 0) {
    lines.push(`SGST: ${money(input.sgst)}`);
  }
  if (input.vat !== undefined && input.vat > 0) {
    lines.push(`VAT: ${money(input.vat)}`);
  }
  if (input.tax !== undefined && input.tax > 0) {
    lines.push(`Tax: ${money(input.tax)}`);
  }
  lines.push(`Total: ${money(input.total)}`);
  lines.push("--------------------------------");
  if (input.paymentStatus?.trim()) {
    lines.push(`Status: ${input.paymentStatus.trim()}`);
  }
  lines.push(`Payment: ${input.paymentMethod.toUpperCase()}`);
  if (input.receiptNumber?.trim()) {
    lines.push(`Receipt Ref: ${input.receiptNumber.trim()}`);
  }

  return lines.join("\n");
}

// Standard ISO/IEC 15417 Code 128 symbol bar/space widths (indices 0..106)
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
];

export interface BarcodeBar {
  x: number;
  width: number;
}

export interface Code128BarsResult {
  totalWidth: number;
  bars: BarcodeBar[];
  encodedText: string;
}

/**
 * Encodes an ASCII string into Code 128B SVG bar positions with 10-module quiet zones.
 */
export function buildCode128Bars(rawValue: string): Code128BarsResult {
  const sanitized = rawValue
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
  const encodedText = sanitized || "URQR-ORDER";

  // Start Code B = 104
  const codes: number[] = [104];
  let checksum = 104;
  for (let i = 0; i < encodedText.length; i += 1) {
    const code = encodedText.charCodeAt(i) - 32;
    codes.push(code);
    checksum += code * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern

  const quietZone = 10;
  let cursor = quietZone;
  const bars: BarcodeBar[] = [];

  for (const sym of codes) {
    const pattern = CODE128_PATTERNS[sym] ?? CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j += 1) {
      const moduleWidth = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, width: moduleWidth });
      }
      cursor += moduleWidth;
    }
  }

  return {
    totalWidth: cursor + quietZone,
    bars,
    encodedText,
  };
}

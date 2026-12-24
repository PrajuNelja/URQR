import { PDF417 } from "pdf417-generator";

/**
 * Receipt barcode encoder:
 * - PDF417 stacked 2D barcode (rectangular) via pdf417-generator so the entire
 *   itemized bill fits cleanly with crisp 2px+ modules on mobile screens and 80mm PDFs.
 * - ISO/IEC 15417 Code-128 fallback helper preserved.
 */

// 107 Code-128 bar/space width patterns (index 0..105 = 6 widths / 11 modules; 106 = STOP = 7 widths / 13 modules)
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const CODE_C_LATCH = 99;
const CODE_B_LATCH = 100;
const CODE_A_LATCH = 101;
const START_A = 103;
const START_B = 104;
const START_C = 105;
const STOP_CODE = 106;

type CodeSet = "A" | "B" | "C";

export interface BarcodeBarRect {
  x: number;
  width: number;
}

export interface EncodedBarcode {
  payload: string;
  svgWidth: number;
  svgHeight: number;
  svgPath: string | null;
  totalModules: number;
  bars: BarcodeBarRect[];
}

export interface ReceiptBarcodeItem {
  name: string;
  quantity: number;
  unitPricePaise?: number;
  lineTotalPaise?: number;
}

export interface ReceiptBarcodeInput {
  hotelName?: string | null;
  hotelGstin?: string | null;
  billNumber?: string | null;
  formattedTimestamp?: string | null;
  displayTable?: string | null;
  orderNumber?: string | null;
  orderNumbers?: string[];
  items?: ReceiptBarcodeItem[];
  subtotalPaise?: number;
  discountPaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  taxPaise?: number;
  paymentMode?: string | null;
  settledBy?: string | null;
  isPaid: boolean;
  totalPaise: number;
  receiptNumber?: string | null;
}

function sanitizeAsciiPayload(raw: string): string {
  return Array.from(raw)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (ch === "\n") return "\n";
      if (code >= 32 && code <= 126) return ch;
      return " ";
    })
    .join("");
}

function canEncodeInA(code: number): boolean {
  return (code >= 32 && code <= 95) || code === 10 || code === 13;
}

function codeAValue(code: number): number {
  if (code >= 32 && code <= 95) return code - 32;
  return code + 64; // control chars 0..31 -> 64..95 (LF '\n' = 10 -> 74)
}

function canEncodeInB(code: number): boolean {
  return code >= 32 && code <= 126;
}

function codeBValue(code: number): number {
  return code - 32;
}

function countLeadingDigits(text: string, start: number): number {
  let count = 0;
  while (start + count < text.length) {
    const code = text.charCodeAt(start + count);
    if (code < 48 || code > 57) break;
    count += 1;
  }
  return count;
}

/**
 * Encodes an ASCII (+ LF newline) string using Code-128 Sets A, B, and C
 * with automatic Code-128C numeric pair compression to keep bar count minimal.
 */
export function encodeCode128(rawText: string): { totalModules: number; bars: BarcodeBarRect[] } {
  const text = sanitizeAsciiPayload(rawText) || "URQR";
  const values: number[] = [];

  const initialDigits = countLeadingDigits(text, 0);
  let activeSet: CodeSet;
  let idx = 0;

  if (initialDigits >= 4 && (initialDigits % 2 === 0 || initialDigits > 4)) {
    activeSet = "C";
    values.push(START_C);
  } else {
    const firstCode = text.charCodeAt(0);
    activeSet = canEncodeInA(firstCode) && !canEncodeInB(firstCode) ? "A" : canEncodeInA(firstCode) ? "A" : "B";
    values.push(activeSet === "A" ? START_A : START_B);
  }

  while (idx < text.length) {
    const digitRun = countLeadingDigits(text, idx);
    if (activeSet === "C") {
      if (digitRun >= 2) {
        const pairCount = Math.floor(digitRun / 2);
        for (let p = 0; p < pairCount; p += 1) {
          values.push(Number(text.slice(idx, idx + 2)));
          idx += 2;
        }
        continue;
      }
      const nextCode = text.charCodeAt(idx);
      activeSet = canEncodeInA(nextCode) ? "A" : "B";
      values.push(activeSet === "A" ? CODE_A_LATCH : CODE_B_LATCH);
      continue;
    }

    // Switch to Code C when a numeric run of 4+ digits starts (or 4+ even prefix)
    if (digitRun >= 4) {
      if (digitRun % 2 === 1) {
        // Emit single leading digit in current Set A/B so remaining even digits compress cleanly
        const code = text.charCodeAt(idx);
        values.push(activeSet === "A" ? codeAValue(code) : codeBValue(code));
        idx += 1;
      }
      activeSet = "C";
      values.push(CODE_C_LATCH);
      continue;
    }

    const code = text.charCodeAt(idx);
    if (activeSet === "A") {
      if (canEncodeInA(code)) {
        values.push(codeAValue(code));
      } else {
        activeSet = "B";
        values.push(CODE_B_LATCH);
        values.push(codeBValue(code));
      }
    } else if (canEncodeInB(code)) {
      values.push(codeBValue(code));
    } else {
      activeSet = "A";
      values.push(CODE_A_LATCH);
      values.push(codeAValue(code));
    }
    idx += 1;
  }

  let checksum = values[0];
  for (let i = 1; i < values.length; i += 1) {
    checksum += values[i] * i;
  }
  values.push(checksum % 103);
  values.push(STOP_CODE);

  const quietModules = 10;
  let cursor = quietModules;
  const bars: BarcodeBarRect[] = [];

  for (const val of values) {
    const pattern = CODE128_PATTERNS[val] ?? CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i += 1) {
      const width = Number(pattern[i]);
      if (i % 2 === 0) {
        bars.push({ x: cursor, width });
      }
      cursor += width;
    }
  }

  return {
    totalModules: cursor + quietModules,
    bars,
  };
}

function formatPaymentModeLabel(mode?: string | null, isPaid?: boolean): string {
  const normalized = (mode ?? "").trim().toUpperCase();
  if (normalized === "CASH") return "CASH";
  if (normalized === "UPI") return "UPI";
  if (normalized === "CARD") return "CARD";
  if (normalized === "ONLINE") return "ONLINE";
  if (!isPaid) return "PENDING";
  return normalized || "PAID";
}

function formatHotelHeader(hotelName?: string | null): string {
  return (hotelName ?? "URQR Restaurant")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function formatOrderLabel(input: ReceiptBarcodeInput): string {
  const uniqueOrders = Array.from(
    new Set(
      (input.orderNumbers ?? [])
        .map((id) => id.trim())
        .filter((id) => id.length > 0),
    ),
  );
  if (uniqueOrders.length > 1) {
    return uniqueOrders.join(", #");
  }
  return (
    uniqueOrders[0] ||
    input.orderNumber?.trim() ||
    input.billNumber?.trim() ||
    input.receiptNumber?.trim() ||
    "ORDER"
  );
}

/**
 * Builds a complete QR / barcode payload containing the full bill details
 * (Hotel, GSTIN, Bill/Order/Date/Table, Items with unit & line price, Taxes, Payment Mode, Settled By, Total).
 */
export function buildReceiptBarcode(input: ReceiptBarcodeInput): EncodedBarcode {
  const hotel = formatHotelHeader(input.hotelName);
  const order = formatOrderLabel(input);
  const mode = formatPaymentModeLabel(input.paymentMode, input.isPaid);
  const formatAmt = (paise: number) => `INR ${(Math.max(0, paise) / 100).toFixed(2)}`;

  const lines: string[] = [hotel];
  if (input.hotelGstin?.trim()) {
    lines.push(`GSTIN : ${input.hotelGstin.trim()}`);
  }
  lines.push("--------------------------------");
  if (input.billNumber?.trim()) {
    lines.push(`BILL  : ${input.billNumber.trim()}`);
  }
  lines.push(`ORDER : #${order}`);
  if (input.formattedTimestamp?.trim()) {
    lines.push(`DATE  : ${input.formattedTimestamp.trim()}`);
  }
  if (input.displayTable?.trim()) {
    lines.push(`TABLE : ${input.displayTable.trim().toUpperCase()}`);
  }
  if (input.items && input.items.length > 0) {
    lines.push("--------------------------------");
    input.items.forEach((item, index) => {
      const cleanName = item.name.trim().replace(/\s+/g, " ").toUpperCase();
      const qty = Math.max(1, item.quantity);
      const unitPaise =
        typeof item.unitPricePaise === "number"
          ? item.unitPricePaise
          : typeof item.lineTotalPaise === "number"
            ? Math.round(item.lineTotalPaise / qty)
            : undefined;
      const unitPart =
        typeof unitPaise === "number" ? ` @ ${formatAmt(unitPaise)}` : "";
      const pricePart =
        typeof item.lineTotalPaise === "number"
          ? ` = ${formatAmt(item.lineTotalPaise)}`
          : "";
      lines.push(`${index + 1}. ${cleanName} (${qty}x${unitPart})${pricePart}`);
    });
  }
  lines.push("--------------------------------");
  if (typeof input.subtotalPaise === "number") {
    lines.push(`SUB   : ${formatAmt(input.subtotalPaise)}`);
  }
  if (typeof input.discountPaise === "number" && input.discountPaise > 0) {
    lines.push(`DISC  : -${formatAmt(input.discountPaise)}`);
  }
  if (typeof input.cgstPaise === "number" && input.cgstPaise > 0) {
    lines.push(`CGST  : ${formatAmt(input.cgstPaise)}`);
  }
  if (typeof input.sgstPaise === "number" && input.sgstPaise > 0) {
    lines.push(`SGST  : ${formatAmt(input.sgstPaise)}`);
  }
  if (typeof input.taxPaise === "number" && input.taxPaise > 0) {
    lines.push(`TAX   : ${formatAmt(input.taxPaise)}`);
  }
  lines.push(`TOTAL : ${formatAmt(input.totalPaise)}`);
  lines.push("--------------------------------");
  lines.push(`STATUS: ${input.isPaid ? "PAID" : "UNPAID"}`);
  lines.push(`MODE  : ${mode}`);
  if (input.receiptNumber?.trim()) {
    lines.push(`REF   : ${input.receiptNumber.trim()}`);
  }

  const payload = lines.join("\n");
  try {
    const pathParts: string[] = [];
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext() {
        return {
          fillStyle: "",
          scale() {},
          fillRect(x: number, y: number, w: number, h: number) {
            if (w === mockCanvas.width && h === mockCanvas.height) return;
            pathParts.push(`M${x} ${y}h${w}v${h}h-${w}z`);
          },
        };
      },
    };
    PDF417.draw(payload, mockCanvas, 2.5, 2, 1, "#111827");
    if (mockCanvas.width > 0 && mockCanvas.height > 0 && pathParts.length > 0) {
      return {
        payload,
        svgWidth: mockCanvas.width,
        svgHeight: mockCanvas.height,
        svgPath: pathParts.join(""),
        totalModules: mockCanvas.width,
        bars: [],
      };
    }
  } catch {
    // Fall back to Code-128 bars if PDF417 generation fails
  }
  const encoded = encodeCode128(payload);
  return {
    payload,
    svgWidth: encoded.totalModules,
    svgHeight: 52,
    svgPath: null,
    totalModules: encoded.totalModules,
    bars: encoded.bars,
  };
}

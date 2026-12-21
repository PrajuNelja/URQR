import { type PublicOrderItemExtended } from "./customerApi";
import { PDF417 } from "pdf417-generator";
import { buildReceiptBarcode } from "./barcode";
import { formatGstRateLabel, formatINR, getOrderLineBasePaise } from "./money";

export interface ThermalReceiptImageParams {
  hotelName: string;
  hotelAddress: string | null;
  hotelPhone: string | null;
  hotelGstin: string | null;
  billNumber: string;
  formattedTimestamp: string;
  displayTable: string;
  orderNumber: string;
  orderNumbers?: string[];
  items: PublicOrderItemExtended[];
  subtotalPaise: number;
  discountPaise?: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  totalPaise: number;
  hasOrder: boolean;
  paymentMode: string;
  settledBy?: string | null;
  isPaid: boolean;
  receiptNumber: string;
}

const CANVAS_WIDTH = 384;
const PAPER_X = 16;
const PAPER_W = CANVAS_WIDTH - PAPER_X * 2;
const INNER_X = PAPER_X + 18;
const INNER_W = PAPER_W - 36;
const RIGHT_X = PAPER_X + PAPER_W - 18;
const DPI_SCALE = 3;

const COLORS = {
  outerBg: "#E5E7EB",
  paper: "#FFFFFF",
  border: "#D1D5DB",
  dashed: "#9CA3AF",
  itemDash: "#D1D5DB",
  text: "#111827",
  muted: "#4B5563",
};

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  breakLongWords = false,
): string[] {
  if (!text) return [""];
  const lines: string[] = [];
  const words = text.split(/\s+/);
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
    }
    if (breakLongWords && ctx.measureText(word).width > maxWidth) {
      let chunk = "";
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width <= maxWidth) {
          chunk += ch;
        } else {
          if (chunk) lines.push(chunk);
          chunk = ch;
        }
      }
      current = chunk;
    } else {
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function drawDashedRule(
  ctx: CanvasRenderingContext2D,
  y: number,
  color = COLORS.dashed,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(INNER_X, y);
  ctx.lineTo(RIGHT_X, y);
  ctx.stroke();
  ctx.restore();
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function decodeDataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return null;
  const base64 = dataUrl.slice(commaIdx + 1);
  if (!base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Wraps baseline JPEG bytes in a valid single-page PDF 1.4 binary sized to 80mm thermal width.
 */
function buildSinglePagePdfFromJpeg(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number,
): Blob {
  const encoder = new TextEncoder();
  const pageWidthPt = 226.77; // 80mm in PDF points (72 pt/in)
  const pageHeightPt = Number(((pageWidthPt * pixelHeight) / Math.max(1, pixelWidth)).toFixed(2));

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const pushStr = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const startObj = (objNum: number) => {
    offsets[objNum] = cursor;
    pushStr(`${objNum} 0 obj\n`);
  };
  const endObj = () => pushStr("\nendobj\n");

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>");
  endObj();

  startObj(2);
  pushStr("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  endObj();

  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt.toFixed(2)} ${pageHeightPt.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  endObj();

  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream");
  endObj();

  const drawStream = `q\n${pageWidthPt.toFixed(2)} 0 0 ${pageHeightPt.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${drawStream.length} >>\nstream\n${drawStream}endstream`);
  endObj();

  const xrefOffset = cursor;
  pushStr("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const merged = concatUint8Arrays(chunks);
  const pdfBuffer = merged.buffer.slice(
    merged.byteOffset,
    merged.byteOffset + merged.byteLength,
  ) as ArrayBuffer;
  return new Blob([pdfBuffer], { type: "application/pdf" });
}

/**
 * Renders the Styled 80mm thermal receipt onto an offscreen @3x canvas WITHOUT any roller stand at the top,
 * preserving the exact barcode geometry.
 */
function renderThermalReceiptCanvas(
  params: ThermalReceiptImageParams,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx) return null;

  const sansFont = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const monoFont = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

  const discountPaise = params.discountPaise ?? 0;
  const taxablePaise = Math.max(0, params.subtotalPaise - discountPaise);
  const otherTaxPaise = Math.max(
    0,
    params.taxPaise - params.cgstPaise - params.sgstPaise,
  );
  const formattedOrders =
    params.orderNumbers && params.orderNumbers.length > 1
      ? params.orderNumbers.map((n) => `#${n}`).join(", ")
      : `#${params.orderNumber}`;
  const contactLine = [
    params.hotelAddress,
    params.hotelPhone ? `Ph: ${params.hotelPhone}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  ctx.font = `700 17px ${sansFont}`;
  const hotelLines = wrapText(ctx, params.hotelName.toUpperCase(), INNER_W - 8);
  ctx.font = `400 11px ${monoFont}`;
  const contactLines = contactLine ? wrapText(ctx, contactLine, INNER_W - 6) : [];

  const metaRows: Array<[string, string]> = [
    ["Bill No.", params.billNumber],
    ["Date & Time", params.formattedTimestamp],
    ["Order Type", `Dine In · ${params.displayTable}`],
    ["Order No.", formattedOrders],
  ];
  const measuredMeta = metaRows.map(([label, value]) => {
    ctx!.font = `600 11.5px ${monoFont}`;
    const labelW = ctx!.measureText(label).width + 14;
    ctx!.font = `400 11.5px ${monoFont}`;
    const valLines = wrapText(ctx!, value, Math.max(96, INNER_W - labelW), true);
    return { label, valLines };
  });

  // Styled 80mm 4-column widths: ITEM (left), QTY (28), UNIT (62), TOTAL (66)
  const itemColW = INNER_W - (28 + 62 + 66 + 12);
  const measuredItems = params.items.map((item, idx) => {
    const lineGrossPaise = getOrderLineBasePaise(item);
    const effectiveUnitPaise =
      item.quantity > 0
        ? Math.round(lineGrossPaise / item.quantity)
        : item.unitPricePaise;
    ctx!.font = `400 11.5px ${monoFont}`;
    const nameLines = wrapText(ctx!, `${idx + 1}. ${item.name}`, itemColW, true).slice(0, 2);
    return {
      nameLines,
      qty: String(item.quantity),
      unit: formatINR(effectiveUnitPaise),
      total: formatINR(lineGrossPaise),
    };
  });

  const paymentStatusText = params.isPaid
    ? "Paid"
    : params.paymentMode.toUpperCase() === "CASH"
      ? "Pay at Counter"
      : "Pending Confirmation";
  const footerRows: Array<[string, string]> = [
    ["Payment Status", paymentStatusText],
    ["Payment Mode", params.paymentMode],
    ...(params.settledBy ? ([["Settled By", params.settledBy]] as Array<[string, string]>) : []),
    ["Receipt Ref", params.receiptNumber],
  ];
  const measuredFooter = footerRows.map(([label, value]) => {
    ctx!.font = `400 11.5px ${monoFont}`;
    const labelW = ctx!.measureText(label).width + 14;
    const valLines = wrapText(ctx!, value, Math.max(96, INNER_W - labelW), true);
    return { label, valLines };
  });

  const barcode = buildReceiptBarcode({
    hotelName: params.hotelName,
    billNumber: params.billNumber,
    displayTable: params.displayTable,
    orderNumber: params.orderNumber,
    orderNumbers: params.orderNumbers,
    items: params.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      lineTotalPaise: getOrderLineBasePaise(item),
    })),
    subtotalPaise: params.subtotalPaise,
    discountPaise,
    taxPaise: params.taxPaise,
    paymentMode: params.paymentMode,
    isPaid: params.isPaid,
    totalPaise: params.hasOrder ? params.totalPaise : 0,
    receiptNumber: params.receiptNumber,
  });

  const taxRowsCount =
    3 + (discountPaise > 0 ? 1 : 0) + (otherTaxPaise > 0 ? 1 : 0);

  let height = 16; // top margin (NO roller stand)
  height += 20; // inner top padding
  height += 42 + 10; // bordered utensil logo box
  height += hotelLines.length * 22 + 4;
  height += 18; // tagline with side lines
  height += contactLines.length * 16 + (contactLines.length > 0 ? 4 : 0);
  height += params.hotelGstin ? 18 : 0;
  height += 14; // dashed divider padding
  height += measuredMeta.reduce((acc, m) => acc + m.valLines.length * 16 + 3, 0) + 14;
  height += 22; // ITEM QTY UNIT TOTAL header
  height += measuredItems.reduce(
    (acc, it) => acc + it.nameLines.length * 16 + 10,
    0,
  ) + 12;
  height += taxRowsCount * 17 + 10 + 30 + 12; // Totals + double-bordered GRAND TOTAL
  height += measuredFooter.reduce((acc, f) => acc + f.valLines.length * 16 + 3, 0) + 14;
  const barcodeRenderWidth = Math.min(280, INNER_W);
  const barcodeRenderHeight = Math.max(
    44,
    Math.round(
      (barcode.svgHeight / Math.max(1, barcode.svgWidth)) * barcodeRenderWidth,
    ),
  );
  height += 22 + barcodeRenderHeight + 14; // THANK YOU + barcode + bottom padding
  height += 10; // serrated zigzag bottom edge
  height += 16; // bottom margin

  canvas.width = CANVAS_WIDTH * DPI_SCALE;
  canvas.height = height * DPI_SCALE;
  ctx.scale(DPI_SCALE, DPI_SCALE);

  // Outer white/clean backdrop around 80mm receipt paper
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CANVAS_WIDTH, height);

  // Subtle paper area fill inside margins
  ctx.fillStyle = COLORS.outerBg;
  ctx.fillRect(0, 0, CANVAS_WIDTH, height);

  const paperTop = 16;
  const paperBottom = height - 26;

  // Clean Styled 80mm white thermal paper sheet (no top roller bar)
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.08)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(PAPER_X, paperTop, PAPER_W, paperBottom - paperTop);
  ctx.restore();

  // Crisp paper top/side borders
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAPER_X + 0.5, paperBottom);
  ctx.lineTo(PAPER_X + 0.5, paperTop + 0.5);
  ctx.lineTo(PAPER_X + PAPER_W - 0.5, paperTop + 0.5);
  ctx.lineTo(PAPER_X + PAPER_W - 0.5, paperBottom);
  ctx.stroke();

  // Serrated Zigzag Bottom Edge
  ctx.fillStyle = COLORS.paper;
  ctx.beginPath();
  ctx.moveTo(PAPER_X, paperBottom);
  const toothCount = 32;
  const toothW = PAPER_W / toothCount;
  for (let i = 0; i < toothCount; i++) {
    const midX = PAPER_X + i * toothW + toothW / 2;
    const endX = PAPER_X + (i + 1) * toothW;
    ctx.lineTo(midX, paperBottom + 10);
    ctx.lineTo(endX, paperBottom);
  }
  ctx.closePath();
  ctx.fill();

  let y = paperTop + 20;

  // Styled 80mm framed fork & knife logo box
  const logoSize = 42;
  const logoX = CANVAS_WIDTH / 2 - logoSize / 2;
  ctx.strokeStyle = COLORS.text;
  ctx.lineWidth = 1.5;
  drawRoundRect(ctx, logoX, y, logoSize, logoSize, 6);
  ctx.stroke();

  const iconOx = logoX + 9;
  const iconOy = y + 9;
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  // Fork tines & handle matching Styled 80mm SVG
  ctx.moveTo(iconOx + 7, iconOy + 3);
  ctx.lineTo(iconOx + 7, iconOy + 10);
  ctx.quadraticCurveTo(iconOx + 9, iconOy + 12, iconOx + 11, iconOy + 10);
  ctx.lineTo(iconOx + 11, iconOy + 3);
  ctx.moveTo(iconOx + 9, iconOy + 3);
  ctx.lineTo(iconOx + 9, iconOy + 21);
  // Knife blade & handle
  ctx.moveTo(iconOx + 16, iconOy + 3);
  ctx.quadraticCurveTo(iconOx + 18, iconOy + 7.5, iconOx + 16, iconOy + 12);
  ctx.lineTo(iconOx + 16, iconOy + 21);
  ctx.stroke();
  y += logoSize + 10;

  // Restaurant Name, Tagline with lines, Address & Bold GSTIN
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 17px ${sansFont}`;
  for (const line of hotelLines) {
    ctx.fillText(line, CANVAS_WIDTH / 2, y + 15);
    y += 22;
  }

  ctx.font = `600 10.5px ${monoFont}`;
  const taglineText = "GOOD FOOD. GREAT MEMORIES.";
  const tagWidth = ctx.measureText(taglineText).width;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(taglineText, CANVAS_WIDTH / 2, y + 11);
  ctx.strokeStyle = COLORS.dashed;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(CANVAS_WIDTH / 2 - tagWidth / 2 - 24, y + 7);
  ctx.lineTo(CANVAS_WIDTH / 2 - tagWidth / 2 - 6, y + 7);
  ctx.moveTo(CANVAS_WIDTH / 2 + tagWidth / 2 + 6, y + 7);
  ctx.lineTo(CANVAS_WIDTH / 2 + tagWidth / 2 + 24, y + 7);
  ctx.stroke();
  y += 18;

  if (contactLines.length > 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `400 11px ${monoFont}`;
    for (const line of contactLines) {
      ctx.fillText(line, CANVAS_WIDTH / 2, y + 11);
      y += 16;
    }
    y += 4;
  }
  if (params.hotelGstin) {
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 11.5px ${monoFont}`;
    ctx.fillText(`GSTIN: ${params.hotelGstin}`, CANVAS_WIDTH / 2, y + 12);
    y += 18;
  }

  y += 6;
  drawDashedRule(ctx, y);
  y += 10;

  // Metadata rows
  for (const row of measuredMeta) {
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = `600 11.5px ${monoFont}`;
    ctx.fillText(row.label, INNER_X, y + 12);

    ctx.textAlign = "right";
    ctx.font = `${row.label === "Order No." ? 700 : 500} 11.5px ${monoFont}`;
    for (const vLine of row.valLines) {
      ctx.fillText(vLine, RIGHT_X, y + 12);
      y += 16;
    }
    y += 3;
  }

  y += 4;
  drawDashedRule(ctx, y);
  y += 10;

  // Styled 80mm 4-Column Item Header: ITEM | QTY | UNIT | TOTAL
  const totalColX = RIGHT_X;
  const unitColX = RIGHT_X - 70;
  const qtyColX = unitColX - 66;

  ctx.font = `700 11px ${monoFont}`;
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = "left";
  ctx.fillText("ITEM", INNER_X, y + 11);
  ctx.textAlign = "right";
  ctx.fillText("QTY", qtyColX, y + 11);
  ctx.fillText("UNIT", unitColX, y + 11);
  ctx.fillText("TOTAL", totalColX, y + 11);
  y += 16;
  ctx.strokeStyle = COLORS.text;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(INNER_X, y);
  ctx.lineTo(RIGHT_X, y);
  ctx.stroke();
  y += 6;

  // Item rows
  for (let i = 0; i < measuredItems.length; i++) {
    const item = measuredItems[i];
    const startY = y;
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = `400 11.5px ${monoFont}`;
    for (const nLine of item.nameLines) {
      ctx.fillText(nLine, INNER_X, y + 12);
      y += 16;
    }

    ctx.textAlign = "right";
    ctx.fillStyle = COLORS.text;
    ctx.fillText(item.qty, qtyColX, startY + 12);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(item.unit, unitColX, startY + 12);
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 11.5px ${monoFont}`;
    ctx.fillText(item.total, totalColX, startY + 12);

    if (i < measuredItems.length - 1) {
      drawDashedRule(ctx, y + 5, COLORS.itemDash);
    }
    y += 10;
  }

  y += 2;
  drawDashedRule(ctx, y);
  y += 10;

  // Totals Breakdown
  const totalLines: Array<[string, string, boolean?]> = [
    ["SUBTOTAL", params.hasOrder ? formatINR(params.subtotalPaise) : "₹0.00", true],
    ...(discountPaise > 0
      ? ([["DISCOUNT", `−${formatINR(discountPaise)}`, false]] as Array<[string, string, boolean?]>)
      : []),
    [formatGstRateLabel("CGST", params.cgstPaise, taxablePaise), formatINR(params.cgstPaise), false],
    [formatGstRateLabel("SGST", params.sgstPaise, taxablePaise), formatINR(params.sgstPaise), false],
    ...(otherTaxPaise > 0 ? ([["OTHER TAX", formatINR(otherTaxPaise), false]] as Array<[string, string, boolean]>) : []),
  ];
  for (const [label, value, boldVal] of totalLines) {
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = `400 11.5px ${monoFont}`;
    ctx.fillText(label, INNER_X, y + 11);
    ctx.textAlign = "right";
    ctx.font = `${boldVal ? 700 : 400} 11.5px ${monoFont}`;
    ctx.fillText(value, RIGHT_X, y + 11);
    y += 17;
  }

  y += 4;
  ctx.strokeStyle = COLORS.text;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(INNER_X, y);
  ctx.lineTo(RIGHT_X, y);
  ctx.stroke();
  y += 6;

  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 14.5px ${sansFont}`;
  ctx.fillText("GRAND TOTAL", INNER_X, y + 14);
  ctx.textAlign = "right";
  ctx.font = `700 14.5px ${monoFont}`;
  ctx.fillText(params.hasOrder ? formatINR(params.totalPaise) : "₹0.00", RIGHT_X, y + 14);
  y += 22;

  ctx.strokeStyle = COLORS.text;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(INNER_X, y);
  ctx.lineTo(RIGHT_X, y);
  ctx.stroke();
  y += 10;

  // Payment Status, Mode, Settled By & Receipt Ref
  for (const row of measuredFooter) {
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = `400 11.5px ${monoFont}`;
    ctx.fillText(row.label, INNER_X, y + 12);

    ctx.textAlign = "right";
    ctx.font = `${row.label === "Payment Status" || row.label === "Payment Mode" ? 700 : 600} 11.5px ${monoFont}`;
    for (const vLine of row.valLines) {
      ctx.fillText(vLine, RIGHT_X, y + 12);
      y += 16;
    }
    y += 3;
  }

  y += 4;
  drawDashedRule(ctx, y);
  y += 12;

  // Closing & simple compact 1D barcode (zero text below barcode)
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 11.5px ${monoFont}`;
  ctx.fillText("THANK YOU, VISIT AGAIN!", CANVAS_WIDTH / 2, y + 11);
  y += 18;

  const barcodeWidth = Math.min(280, INNER_W);
  const barcodeHeight = Math.round(
    (barcode.svgHeight / Math.max(1, barcode.svgWidth)) * barcodeWidth,
  );
  const barcodeStartX = CANVAS_WIDTH / 2 - barcodeWidth / 2;

  let drewPdf417 = true;
  try {
    const offscreen = document.createElement("canvas");
    PDF417.draw(barcode.payload, offscreen, 2.5, 2, 2, "#111827");
    ctx.drawImage(offscreen, barcodeStartX, y, barcodeWidth, barcodeHeight);
  } catch {
    drewPdf417 = false;
  }

  if (!drewPdf417) {
    const modulePx = barcodeWidth / Math.max(1, barcode.totalModules);
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(barcodeStartX, y, barcodeWidth, barcodeHeight);
    ctx.fillStyle = COLORS.text;
    for (const bar of barcode.bars) {
      ctx.fillRect(
        barcodeStartX + bar.x * modulePx,
        y,
        bar.width * modulePx,
        barcodeHeight,
      );
    }
  }

  return canvas;
}

/**
 * Generates a direct 80mm Styled PDF receipt Blob (no top roller bar, exact barcode preserved)
 * for downloading and direct PDF sharing.
 */
export async function renderThermalReceiptPdfBlob(
  params: ThermalReceiptImageParams,
): Promise<Blob | null> {
  const canvas = renderThermalReceiptCanvas(params);
  if (!canvas) return null;
  try {
    const jpegUrl = canvas.toDataURL("image/jpeg", 0.96);
    const jpegBytes = decodeDataUrlToBytes(jpegUrl);
    if (!jpegBytes || jpegBytes.length === 0) return null;
    return buildSinglePagePdfFromJpeg(jpegBytes, canvas.width, canvas.height);
  } catch {
    return null;
  }
}

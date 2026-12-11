import QRCode from "qrcode";

export interface QrBatchSticker {
  tableCode: string;
  label: string;
  qrToken: string | null;
  customerPath: string;
  fullUrl: string;
}

/**
 * Generates an ISO/IEC 18004 QR code module matrix for preview & batch sticker sheets.
 */
export function buildQrMatrix(text: string): boolean[][] {
  const qr = QRCode.create(text || " ", { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const grid: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    grid.push(row);
  }
  return grid;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildBatchQrSvgSheet(
  hotelName: string,
  stickers: QrBatchSticker[],
): string {
  const cols = 3;
  const cardWidth = 240;
  const cardHeight = 290;
  const gap = 20;
  const padding = 24;
  const rows = Math.max(1, Math.ceil(stickers.length / cols));
  const width = padding * 2 + cols * cardWidth + (cols - 1) * gap;
  const height = padding * 2 + rows * cardHeight + (rows - 1) * gap;

  const cardsSvg = stickers
    .map((sticker, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = padding + col * (cardWidth + gap);
      const y = padding + row * (cardHeight + gap);
      const matrix = buildQrMatrix(sticker.fullUrl);
      const size = matrix.length || 21;
      const qrBoxSize = 126;
      const cellSize = Number((qrBoxSize / size).toFixed(3));
      const qrOriginX = x + (cardWidth - qrBoxSize) / 2;
      const qrOriginY = y + 76;

      const rects = matrix
        .flatMap((line, r) =>
          line.map((filled, c) =>
            filled
              ? `<rect x="${(qrOriginX + c * cellSize).toFixed(2)}" y="${(qrOriginY + r * cellSize).toFixed(2)}" width="${cellSize}" height="${cellSize}" fill="#3B2A1E"/>`
              : "",
          ),
        )
        .join("");

      return `
        <g>
          <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="12" fill="#FFFDF8" stroke="#E4D8C3" stroke-width="2"/>
          <text x="${x + cardWidth / 2}" y="${y + 28}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#8B5E3C">${escapeXml(hotelName.toUpperCase())}</text>
          <text x="${x + cardWidth / 2}" y="${y + 52}" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#3B2A1E">${escapeXml(sticker.label)} (${escapeXml(sticker.tableCode)})</text>
          <rect x="${qrOriginX - 8}" y="${qrOriginY - 8}" width="${qrBoxSize + 16}" height="${qrBoxSize + 16}" rx="8" fill="#FFFFFF" stroke="#E4D8C3"/>
          ${rects}
          <text x="${x + cardWidth / 2}" y="${y + 236}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="600" fill="#5E4F42">SCAN TO VIEW MENU &amp; ORDER</text>
          <text x="${x + cardWidth / 2}" y="${y + 258}" text-anchor="middle" font-family="monospace" font-size="8" fill="#7A6A5A">${escapeXml(sticker.customerPath.slice(0, 42))}</text>
        </g>
      `;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#F5EEE0"/>
  ${cardsSvg}
</svg>`;
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

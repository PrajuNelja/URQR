export interface QrBatchSticker {
  tableCode: string;
  label: string;
  qrToken: string | null;
  customerPath: string;
  fullUrl: string;
}

/**
 * Generates a deterministic 21x21 QR-style matrix SVG grid for preview & batch sticker sheets
 * without requiring an external QR rendering dependency.
 */
export function buildQrMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  const drawFinder = (top: number, left: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[top + r][left + c] = isBorder || isCore;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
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
      const cellSize = 6;
      const qrOriginX = x + (cardWidth - 21 * cellSize) / 2;
      const qrOriginY = y + 76;

      const rects = matrix
        .flatMap((line, r) =>
          line.map((filled, c) =>
            filled
              ? `<rect x="${qrOriginX + c * cellSize}" y="${qrOriginY + r * cellSize}" width="${cellSize}" height="${cellSize}" fill="#3B2A1E"/>`
              : "",
          ),
        )
        .join("");

      return `
        <g>
          <rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="12" fill="#FFFDF8" stroke="#E4D8C3" stroke-width="2"/>
          <text x="${x + cardWidth / 2}" y="${y + 28}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#8B5E3C">${escapeXml(hotelName.toUpperCase())}</text>
          <text x="${x + cardWidth / 2}" y="${y + 52}" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#3B2A1E">${escapeXml(sticker.label)} (${escapeXml(sticker.tableCode)})</text>
          <rect x="${qrOriginX - 8}" y="${qrOriginY - 8}" width="${21 * cellSize + 16}" height="${21 * cellSize + 16}" rx="8" fill="#FFFFFF" stroke="#E4D8C3"/>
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

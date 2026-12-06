import { useMemo } from "react";
import { buildCode128Bars } from "./receiptBarcode";

export interface ReceiptBarcodeProps {
  value: string;
  orderId: string;
  payload: string;
  className?: string;
}

/**
 * Crisp 1D Code 128 SVG barcode for thermal/modal receipts (HRI disabled to avoid duplicating Order No.).
 */
export function ReceiptBarcode({
  value,
  orderId,
  payload,
  className = "",
}: ReceiptBarcodeProps) {
  const { totalWidth, bars } = useMemo(() => buildCode128Bars(value), [value]);

  return (
    <svg
      role="img"
      aria-label={`Order barcode ${orderId}`}
      data-barcode-value={value}
      data-barcode-payload={payload}
      viewBox={`0 0 ${totalWidth} 44`}
      shapeRendering="crispEdges"
      fill="currentColor"
      className={`block w-[212px] max-w-full h-[44px] text-[#111827] ${className}`.trim()}
    >
      {bars.map((bar, index) => (
        <rect
          key={`${index}-${bar.x}`}
          x={bar.x}
          y={0}
          width={bar.width}
          height={44}
        />
      ))}
    </svg>
  );
}

export default ReceiptBarcode;

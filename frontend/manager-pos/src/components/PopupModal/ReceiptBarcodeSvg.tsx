import { QRCodeSVG } from "qrcode.react";

export interface ReceiptBarcodeProps {
  value: string;
  orderId: string;
  payload: string;
  className?: string;
}

/**
 * Crisp 2D QR code for thermal/modal receipts encoding the complete itemized bill.
 */
export function ReceiptBarcode({
  value,
  orderId,
  payload,
  className = "",
}: ReceiptBarcodeProps) {
  return (
    <QRCodeSVG
      role="img"
      aria-label={`Order barcode ${orderId}`}
      data-barcode-value={value}
      data-barcode-payload={payload}
      value={payload || value}
      size={132}
      level="M"
      includeMargin={false}
      bgColor="#FFFFFF"
      fgColor="#111827"
      className={`block w-[132px] h-[132px] ${className}`.trim()}
    />
  );
}

export default ReceiptBarcode;

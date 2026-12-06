
import { QRCodeSVG } from "qrcode.react";

export interface UpiPaymentPanelProps {
  totalPaise: number;
  hotelUpiId?: string;
  isSubmitting: boolean;
  error: string | null;
  onConfirm: () => void;
  showConfirmButton?: boolean;
}

const formatINR = (paise: number) => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(paise / 100);
};

export function UpiPaymentPanel({
  totalPaise,
  hotelUpiId,
  isSubmitting,
  error,
  onConfirm,
  showConfirmButton = true,
}: UpiPaymentPanelProps) {
  const amount = (totalPaise / 100).toFixed(2);

  const upiPaymentUrl = hotelUpiId
    ? `upi://pay?${new URLSearchParams({
        pa: hotelUpiId,
        pn: "Hotel Payment",
        am: amount,
        cu: "INR",
      }).toString()}`
    : "";

  return (
    <div className="flex w-full min-h-0 flex-1 flex-col items-center justify-center gap-3.5 px-3 pt-2 pb-5">
      <div className="text-center">
        <p className="text-xs font-bold text-text-muted uppercase tracking-wider">
          Amount to Pay
        </p>

        <p className="text-2xl font-extrabold text-primary mt-1">
          {formatINR(totalPaise)}
        </p>
      </div>

      {hotelUpiId ? (
        <div className="rounded-2xl bg-white p-3.5 shadow-md border-2 border-primary/20 dark:border-[#4A3728]">
          <QRCodeSVG
            value={upiPaymentUrl}
            size={172}
            level="H"
            includeMargin
            role="img"
            aria-label="UPI payment QR code"
            className="block max-w-full"
          />
        </div>
      ) : (
        <div
          role="status"
          className="rounded-xl border border-warning-text/30 bg-warning-bg p-4 text-center text-xs text-warning-text"
        >
          Hotel UPI ID is not configured.
          Please update your hotel payment settings.
        </div>
      )}

      {hotelUpiId && (
        <p className="text-xs text-text-muted">
          UPI ID: {hotelUpiId}
        </p>
      )}

      <p className="text-center text-[11px] text-text-muted dark:text-[#8C7B6D] mb-1">
        Scan QR with any UPI app to pay
      </p>

      {error && (
        <div
          role="alert"
          className="w-full rounded-md border border-error-text bg-error-bg p-2.5 text-center text-xs text-error-text"
        >
          {error}
        </div>
      )}

      {showConfirmButton && (
        <button
          type="button"
          onClick={onConfirm}
          disabled={isSubmitting || !hotelUpiId}
          aria-busy={isSubmitting}
          className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? "Processing..." : "Confirm UPI Payment"}
        </button>
      )}
    </div>
  );
}

export default UpiPaymentPanel;

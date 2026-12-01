export interface UpiPaymentPanelProps {
  totalPaise: number;
  hotelUpiId?: string;
  isSubmitting: boolean;
  error: string | null;
}

// Format Paise to INR
const formatINR = (paise: number) => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(paise / 100);
};

// ==========================================
// YOUR ORIGINAL DEMO QR CODE (RESTORED)
// ==========================================
const DEMO_DOTS = Array.from({ length: 29 * 29 }, (_, index) => ({
  x: index % 29,
  y: Math.floor(index / 29),
})).filter(({ x, y }) => {
  const finder = (x < 9 && y < 9) || (x > 19 && y < 9) || (x < 9 && y > 19);
  return !finder && (x * 17 + y * 23 + x * y * 3) % 9 < 4;
});

function DemoUpiQR() {
  return (
    <svg viewBox="0 0 37 37" width="172" height="172" role="img" aria-label="Demo QR illustration" className="block max-w-full bg-white">
      <rect width="37" height="37" fill="white" />
      <g transform="translate(4 4)">
        {DEMO_DOTS.map(({ x, y }) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#111B2E" />
        ))}
        {[[0, 0], [22, 0], [0, 22]].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <rect x={x} y={y} width="7" height="7" fill="#111B2E" />
            <rect x={x + 1} y={y + 1} width="5" height="5" fill="white" />
            <rect x={x + 2} y={y + 2} width="3" height="3" fill="#111B2E" />
          </g>
        ))}
      </g>
    </svg>
  );
}

export function UpiPaymentPanel({
  totalPaise,
  hotelUpiId,
  error,
}: UpiPaymentPanelProps) {
  
  return (
    <div className="flex w-full min-h-0 flex-1 flex-col items-center justify-center gap-3 p-2">
      
      {/* 1. Added Amount back so formatINR is used */}
      <div className="text-center">
        <p className="text-xs font-bold text-text-muted uppercase tracking-wider">
          Amount to Pay
        </p>
        <p className="text-2xl font-extrabold text-primary mt-1">
          {formatINR(totalPaise)}
        </p>
      </div>

      {/* 2. Your exact layout: QR Code block */}
      <div className="rounded-2xl bg-white p-3.5 shadow-md border-2 border-primary/20 dark:border-[#4A3728]">
        <DemoUpiQR />
      </div>

      {/* 3. UPI Providers */}
      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
        {["GPay", "PhonePe", "Paytm", "BHIM"].map((provider) => (
          <span
            key={provider}
            className="rounded-full bg-surface px-2.5 py-0.5 border border-border-subtle text-[11px] font-semibold text-text-muted dark:bg-[#241C15] dark:border-[#3E2F23] dark:text-[#D4C3B3]"
          >
            {provider}
          </span>
        ))}
      </div>

      {/* 4. Added hotelUpiId back so it is used */}
      {hotelUpiId && (
        <p className="text-xs text-text-muted">UPI ID: {hotelUpiId}</p>
      )}

      {/* 5. Your exact layout: Text */}
      <p className="text-center text-[11px] text-text-muted dark:text-[#8C7B6D]">
        Scan QR with any UPI app to pay
      </p>

      {/* 6. Error message if API fails */}
      {error && (
        <div className="w-full rounded-md border border-error-text bg-error-bg p-2 text-center text-xs text-error-text">
          {error}
        </div>
      )}
    </div>
  );
}
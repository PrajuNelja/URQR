import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { ChairSplitBillPanel } from "../components/ChairSplitBillPanel";
import { StitchCheckoutShell } from "../components/StitchCheckoutShell";
import { formatCustomerSeatLabel, CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

export interface ChairSplitPayPageProps {
  chairCode: string;
  qrToken?: string;
  splitJoinToken?: string;
}

/**
 * Dedicated Pay-Only chair split checkout page for a friend scanning an occupied
 * chair's QR code or opening a friend's shared split link (Scenarios 1.4 & 1.22).
 */
export function ChairSplitPayPage({
  chairCode,
  qrToken,
  splitJoinToken,
}: ChairSplitPayPageProps) {
  const navigate = useNavigate();
  const storedChairSession = useSessionStore((s) => s.getChairSessionToken(chairCode));
  const storedHotelName = useSessionStore((s) => s.hotelName);
  const [settledComplete, setSettledComplete] = useState(false);

  const displayTable = formatCustomerSeatLabel({
    hotelCode: CHAIR_ROUTE_SENTINEL,
    tableCode: chairCode,
    chairCode,
  });

  return (
    <StitchCheckoutShell
      testId="customer-chair-split-pay-page"
      title={`Split Bill · ${displayTable}`}
      subtitle={storedHotelName || "Chair Split Checkout"}
      onBack={() => {
        void navigate({
          to: "/c/$chairCode",
          params: { chairCode },
          ...(qrToken ? { search: { t: qrToken } } : {}),
        });
      }}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2 rounded-[12px] border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2.5 text-xs text-[#7C2D12]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <p className="min-w-0 leading-snug">
            Pay-only chair pass for <span className="font-bold">{displayTable}</span>. Select your dishes or equal share to pay safely — expires automatically when the chair vacates.
          </p>
        </div>

        {settledComplete ? (
          <div
            data-testid="chair-split-settled-card"
            className="flex flex-col items-center gap-2.5 rounded-[14px] border border-[#86EFAC] bg-[#F0FDF4] p-5 text-center text-[#166534]"
          >
            <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            <h2 className="text-base font-extrabold">Chair Bill 100% Paid!</h2>
            <p className="text-xs leading-relaxed">
              Every share on {displayTable} is now settled. Your waiter can vacate the chair whenever your group is ready.
            </p>
          </div>
        ) : null}

        <ChairSplitBillPanel
          chairCode={chairCode}
          qrToken={qrToken}
          chairSessionToken={storedChairSession}
          splitJoinToken={splitJoinToken}
          hotelName={storedHotelName || undefined}
          displayTable={displayTable}
          onSettledChairComplete={() => setSettledComplete(true)}
        />
      </div>
    </StitchCheckoutShell>
  );
}

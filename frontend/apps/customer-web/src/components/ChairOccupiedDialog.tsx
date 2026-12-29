import type { ChairSplitAccessResponse } from "@urqr/types";
import { AlertCircle, MapPin, ShieldAlert, Users } from "lucide-react";
import { formatINR } from "../lib/money";

export interface ChairOccupiedDialogProps {
  chairCode?: string | null;
  message?: string | null;
  splitAccess?: ChairSplitAccessResponse | null;
  onJoinSplitPay?: () => void;
}

/**
 * Responsive, warm-toned dialog shown when a guest scans a QR code for a chair
 * that is already locked by an active dining session or waiting to be vacated.
 * When Split Bill is active on the occupied chair, offers a Pay-Only pass (Scenario 1.4).
 */
export function ChairOccupiedDialog({
  chairCode,
  message,
  splitAccess,
  onJoinSplitPay,
}: ChairOccupiedDialogProps) {
  const cleanChairCode = chairCode?.trim();
  const displayMessage =
    message?.trim() || "Chair is occupied, please move to another chair.";
  const canJoinSplit = Boolean(
    splitAccess?.splitAvailable && splitAccess.splitJoinToken && onJoinSplitPay,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chair-occupied-title"
      data-testid="customer-chair-occupied-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1D12]/65 p-3.5 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-[360px] sm:max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] border border-[#E5D3BC] bg-gradient-to-br from-[#FFF8EC] via-[#FFFCF7] to-[#F3E5D2] shadow-[0_18px_50px_rgba(55,35,19,0.28)]">
        <div className="bg-gradient-to-r from-[#7C2D12] via-[#B45309] to-[#D97706] px-5 pb-5 pt-4 text-white">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/35" />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-white backdrop-blur-xs">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seat Unavailable</span>
            </span>
            {cleanChairCode ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 font-[var(--urqr-font-mono)] text-[11px] font-bold text-[#78350F]">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                <span>Chair {cleanChairCode}</span>
              </span>
            ) : null}
          </div>

          <h2
            id="chair-occupied-title"
            className="mt-3 font-[var(--urqr-font-display)] text-[22px] font-bold leading-tight text-white"
          >
            Chair Occupied
          </h2>
        </div>

        <div className="flex flex-col gap-3.5 px-5 py-4 text-left">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/35 bg-[#FEF3C7]/75 p-3.5">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]"
              aria-hidden="true"
            />
            <p className="text-[13.5px] font-semibold leading-relaxed text-[#451A03]">
              {displayMessage}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E7D8C3] bg-white/80 px-3.5 py-3 text-[12px] leading-relaxed text-[var(--urqr-text-muted)]">
            <p className="font-semibold text-[var(--urqr-text)]">What you can do:</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              <li>Scan the QR code on any empty chair nearby.</li>
              <li>Ask your waiter to assist or relocate your seat.</li>
            </ul>
          </div>

          {canJoinSplit && splitAccess ? (
            <div className="rounded-2xl border border-[#FED7AA] bg-[#FFF7ED] px-3.5 py-3 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#9A3412]">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Splitting this chair bill?</span>
                </span>
                <span className="font-[var(--urqr-font-mono)] text-xs font-bold text-[#7C2D12] tabular-nums">
                  {formatINR(splitAccess.remainingDuePaise)} due
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-snug text-[#7C2D12]">
                Join your friend&apos;s bill as a pay-only guest to pay your equal share or pick your dishes without editing their order.
              </p>
              <button
                type="button"
                data-testid="join-split-pay-btn"
                onClick={onJoinSplitPay}
                className="mt-2.5 inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[var(--urqr-primary-active)]"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Join &amp; Pay Split Share</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

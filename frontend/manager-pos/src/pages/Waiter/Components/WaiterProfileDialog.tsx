import { useEffect } from "react";
import { Mail, User, X } from "lucide-react";

export interface WaiterProfileDialogProps {
  open: boolean;
  onClose: () => void;
  userName?: string | null;
}

function formatWaiterDisplayName(rawName?: string | null): string {
  const clean = rawName?.trim();
  if (!clean) {
    return "Waiter";
  }
  const localPart = clean.includes("@") ? clean.split("@")[0] ?? clean : clean;
  const words = localPart
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
  return words.length > 0 ? words.join(" ") : clean;
}

function formatWaiterEmail(rawName?: string | null): string {
  const clean = rawName?.trim();
  if (!clean) {
    return "Not signed in";
  }
  return clean;
}

/**
 * Simple warm-toned Waiter profile popup styled after Customer Web's ChairOccupiedDialog,
 * showing the logged-in staff member's name and email address.
 */
export function WaiterProfileDialog({
  open,
  onClose,
  userName,
}: WaiterProfileDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const displayName = formatWaiterDisplayName(userName);
  const displayEmail = formatWaiterEmail(userName);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="waiter-profile-title"
      data-testid="waiter-profile-dialog"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1D12]/65 p-3.5 sm:p-4 backdrop-blur-sm"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[360px] sm:max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] border border-[#E5D3BC] bg-gradient-to-br from-[#FFF8EC] via-[#FFFCF7] to-[#F3E5D2] shadow-[0_18px_50px_rgba(55,35,19,0.28)]"
      >
        <div className="bg-gradient-to-r from-[#7C2D12] via-[#B45309] to-[#D97706] px-5 pb-5 pt-4 text-white">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/35" />
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-white">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Waiter Profile</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close waiter profile"
              data-testid="waiter-profile-close-btn"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white transition hover:bg-white/30 cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>

          <h2
            id="waiter-profile-title"
            className="mt-3 text-[22px] font-bold leading-tight text-white"
          >
            {displayName}
          </h2>
        </div>

        <div className="flex flex-col gap-3.5 px-5 pt-5 pb-7 text-left">
          <div className="flex items-center gap-3 rounded-2xl border border-[#F59E0B]/35 bg-[#FEF3C7]/75 p-3.5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B45309]/12 text-[#B45309]">
              <User className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#92400E]">
                Name
              </p>
              <p
                data-testid="waiter-profile-name"
                className="mt-0.5 break-words text-[14px] font-semibold leading-snug text-[#451A03]"
              >
                {displayName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-[#E7D8C3] bg-white/85 px-3.5 py-3.5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#8A5634]/12 text-[#8A5634]">
              <Mail className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#78695B]">
                Email
              </p>
              <p
                data-testid="waiter-profile-email"
                className="mt-0.5 break-all text-[13px] font-semibold leading-snug text-[#2B1F17]"
              >
                {displayEmail}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

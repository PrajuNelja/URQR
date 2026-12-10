import { ArrowLeft } from "lucide-react";
import { VoidCartIcon } from "../icons/UrqrCustomerIcons";

export interface StitchCartHeaderProps {
  subtitle: string;
  showClear: boolean;
  onBack: () => void;
  onClear: () => void;
}

/**
 * Exact Cart header component matching cart_verdant_home_mobile/code.html lines 53-67.
 */
export function StitchCartHeader({
  subtitle,
  showClear,
  onBack,
  onClear,
}: StitchCartHeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-bg)]/95 px-4 py-3 backdrop-blur-sm">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
        <button
          type="button"
          aria-label="Back to menu"
          onClick={onBack}
          className="urqr-focus -ml-1.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--urqr-text)]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] transition-colors hover:bg-[var(--urqr-surface-alt)]">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate font-[var(--urqr-font-display)] text-[16px] font-bold leading-tight text-[var(--urqr-text)]">
            Your Order
          </h1>
          <p className="mt-0.5 truncate text-[11px] font-medium leading-tight text-[var(--urqr-text-muted)]">
            {subtitle}
          </p>
        </div>
      </div>

      {showClear ? (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--urqr-error-border)]/70 bg-[var(--urqr-error-bg)]/50 px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-error)] transition-colors hover:bg-[var(--urqr-error-bg)]"
        >
          <VoidCartIcon size={14} strokeWidth={1.85} />
          <span>Clear</span>
        </button>
      ) : null}
    </header>
  );
}

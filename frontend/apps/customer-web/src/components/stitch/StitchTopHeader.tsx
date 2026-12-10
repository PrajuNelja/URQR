import { type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export interface StitchTopHeaderProps {
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  rightSlot?: ReactNode;
}

/**
 * Reusable Stitch sticky top header matching the 360px Verdant Home spec
 * with safe flex truncation so long order/table numbers never overlap controls.
 */
export function StitchTopHeader({
  title,
  subtitle,
  backLabel = "Back",
  onBack,
  rightSlot,
}: StitchTopHeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
        {onBack ? (
          <button
            type="button"
            aria-label={backLabel}
            onClick={onBack}
            className="urqr-focus -ml-1.5 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--urqr-text)]"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] transition-colors hover:bg-[var(--urqr-surface-container)]">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[20px] text-[var(--urqr-text)]">
            {title}
          </span>
          {subtitle ? (
            <span className="truncate text-[12px] font-medium leading-[16px] text-[var(--urqr-text-muted)]">
              {subtitle}
            </span>
          ) : null}
        </div>
      </div>

      {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
    </header>
  );
}

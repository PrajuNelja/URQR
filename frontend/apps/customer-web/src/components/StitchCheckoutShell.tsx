import { type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export interface StitchCheckoutShellProps {
  title: string;
  subtitle: string;
  backLabel?: string;
  onBack?: () => void;
  headerRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
}

/**
 * Reusable 360px Verdant Home Stitch layout shell with non-overlapping sticky header
 * and bottom action bar for checkout, confirmation, and post-order customer screens.
 */
export function StitchCheckoutShell({
  title,
  subtitle,
  backLabel = "Back",
  onBack,
  headerRight,
  footer,
  children,
  testId,
}: StitchCheckoutShellProps) {
  return (
    <div
      data-testid={testId}
      className="h-dvh w-full overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased"
    >
      <div className="relative mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]">
        <header className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            {onBack ? (
              <button
                type="button"
                aria-label={backLabel}
                onClick={onBack}
                className="urqr-focus -ml-1.5 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--urqr-text)]"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] transition-colors duration-100 hover:bg-[var(--urqr-surface-container)]">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            ) : null}

            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-[var(--urqr-font-display)] text-[16px] font-semibold leading-[20px] text-[var(--urqr-text)] break-words">
                {title}
              </span>
              <span className="text-[11.5px] font-medium leading-[15px] text-[var(--urqr-text-muted)] break-words whitespace-normal">
                {subtitle}
              </span>
            </div>
          </div>

          {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
        </header>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain bg-[var(--urqr-bg)] px-3.5 pt-3 pb-5">
          {children}
        </main>

        {footer ? (
          <footer className="z-20 shrink-0 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

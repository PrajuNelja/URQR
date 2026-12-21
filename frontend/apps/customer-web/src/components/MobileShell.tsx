import { type ReactNode } from "react";
import { ArrowLeft, WifiOff } from "lucide-react";
import { useOnlineStatus } from "../lib/useOnlineStatus";

export interface MobileShellProps {
  hotelName?: string | null;
  tableLabel?: string | null;
  title?: string;
  backLabel?: string;
  onBack?: () => void;
  headerRight?: ReactNode;
  stickyFooter?: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function MobileShell({
  hotelName,
  tableLabel,
  title,
  backLabel = "Back",
  onBack,
  headerRight,
  stickyFooter,
  children,
  testId = "mobile-shell",
}: MobileShellProps) {
  const isOnline = useOnlineStatus();

  return (
    <div
      data-testid={testId}
      className="mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)]"
    >
      <a
        href="#main-content"
        className="urqr-visually-hidden rounded bg-[var(--urqr-primary)] px-3 py-2 text-sm font-medium text-[var(--urqr-on-primary)]"
      >
        Skip to content
      </a>

      <header
        className="z-20 flex min-h-[var(--urqr-header-height)] w-full shrink-0 items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2 shadow-[var(--urqr-shadow-sm)]"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label={backLabel}
              className="urqr-focus inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] text-[var(--urqr-text)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          <div className="min-w-0 flex-1">
            {hotelName ? (
              <p className="truncate text-xs font-medium text-[var(--urqr-text-secondary)]">
                {hotelName}
              </p>
            ) : null}
            {title ? (
              <p className="truncate font-[var(--urqr-font-display)] text-sm font-semibold text-[var(--urqr-text)]">
                {title}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex max-w-[55%] shrink-0 items-center gap-1.5">
          {tableLabel ? (
            <span className="inline-flex min-w-0 max-w-full items-center truncate rounded-[var(--urqr-radius-pill)] border border-[var(--urqr-border)] bg-[var(--urqr-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--urqr-text)]">
              <span className="truncate">{tableLabel}</span>
            </span>
          ) : null}
          {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
        </div>
      </header>

      {!isOnline ? (
        <div
          role="status"
          data-testid="offline-banner"
          className="mx-auto my-1 inline-flex w-fit max-w-[calc(100%-1.5rem)] shrink-0 items-center gap-1.5 rounded-full border border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--urqr-warning)]"
        >
          <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>You are offline. Viewing cached menu; reconnect to place an order.</span>
        </div>
      ) : null}

      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain px-3 py-3 pb-6"
      >
        {children}
      </main>

      {stickyFooter ? (
        <footer className="z-20 shrink-0 border-t border-[var(--urqr-border)] bg-[var(--urqr-bg)]/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-sm">
          {stickyFooter}
        </footer>
      ) : null}
    </div>
  );
}

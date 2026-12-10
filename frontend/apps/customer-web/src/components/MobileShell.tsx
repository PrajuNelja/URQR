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
      className="mx-auto flex min-h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-x-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)]"
    >
      <a
        href="#main-content"
        className="urqr-visually-hidden rounded bg-[var(--urqr-primary)] px-3 py-2 text-sm font-medium text-[var(--urqr-on-primary)]"
      >
        Skip to content
      </a>

      <header
        className="sticky top-0 z-20 flex min-h-[var(--urqr-header-height)] w-full items-center justify-between gap-2 border-b border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2 shadow-[var(--urqr-shadow-sm)]"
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
          className="flex items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--urqr-warning)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>You are offline. Viewing cached menu; reconnect to place an order.</span>
        </div>
      ) : null}

      <main
        id="main-content"
        tabIndex={-1}
        className={`flex min-w-0 flex-1 flex-col px-3 py-3 ${stickyFooter ? "pb-24" : "pb-6"}`}
      >
        {children}
      </main>

      {stickyFooter ? (
        <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-[var(--urqr-shell-max-width)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto">{stickyFooter}</div>
        </footer>
      ) : null}
    </div>
  );
}

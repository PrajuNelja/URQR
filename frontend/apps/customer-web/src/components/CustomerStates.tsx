import { AlertCircle, RefreshCw, SearchX, ShoppingBag, WifiOff } from "lucide-react";

export function MenuSkeleton() {
  return (
    <div
      data-testid="menu-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading restaurant menu"
      className="flex flex-col gap-3"
    >
      <div className="urqr-skeleton h-12 w-full rounded-[var(--urqr-radius-md)]" />
      <div className="flex gap-2 overflow-hidden">
        <div className="urqr-skeleton h-9 w-16 shrink-0 rounded-[var(--urqr-radius-pill)]" />
        <div className="urqr-skeleton h-9 w-24 shrink-0 rounded-[var(--urqr-radius-pill)]" />
        <div className="urqr-skeleton h-9 w-24 shrink-0 rounded-[var(--urqr-radius-pill)]" />
      </div>
      {[1, 2, 3, 4].map((index) => (
        <div
          key={index}
          className="flex items-start justify-between gap-3 rounded-[var(--urqr-radius-lg)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3"
        >
          <div className="flex flex-1 flex-col gap-2">
            <div className="urqr-skeleton h-4 w-3/4" />
            <div className="urqr-skeleton h-3 w-full" />
            <div className="urqr-skeleton h-4 w-20" />
          </div>
          <div className="urqr-skeleton h-10 w-20 shrink-0 rounded-[var(--urqr-radius-md)]" />
        </div>
      ))}
    </div>
  );
}

export function OrderTrackingSkeleton() {
  return (
    <div
      data-testid="order-tracking-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading order tracking status"
      className="flex flex-col gap-3"
    >
      <div className="urqr-skeleton h-24 w-full rounded-[var(--urqr-radius-lg)]" />
      <div className="urqr-skeleton h-44 w-full rounded-[var(--urqr-radius-lg)]" />
      <div className="urqr-skeleton h-32 w-full rounded-[var(--urqr-radius-lg)]" />
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: "search" | "cart";
  actionLabel?: string;
  onAction?: () => void;
  testId?: string;
}

export function EmptyState({
  title,
  description,
  icon = "search",
  actionLabel,
  onAction,
  testId = "empty-state",
}: EmptyStateProps) {
  const Icon = icon === "cart" ? ShoppingBag : SearchX;

  return (
    <section
      data-testid={testId}
      className="flex flex-col items-center justify-center gap-2 rounded-[var(--urqr-radius-lg)] border border-dashed border-[var(--urqr-border-strong)] bg-[var(--urqr-surface)] px-4 py-8 text-center"
    >
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--urqr-accent-soft)] text-[var(--urqr-primary)]">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h2 className="text-base font-semibold text-[var(--urqr-text)]">{title}</h2>
      <p className="text-xs leading-relaxed text-[var(--urqr-text-secondary)]">
        {description}
      </p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="urqr-focus mt-2 inline-flex min-h-[44px] items-center justify-center rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-2 text-sm font-semibold text-[var(--urqr-on-primary)]"
        >
          {actionLabel}
        </button>
      ) : null}
    </section>
  );
}

export interface ErrorRecoveryStateProps {
  title: string;
  message: string;
  isOffline?: boolean;
  onRetry?: () => void;
  testId?: string;
}

export function ErrorRecoveryState({
  title,
  message,
  isOffline = false,
  onRetry,
  testId = "error-recovery-state",
}: ErrorRecoveryStateProps) {
  const Icon = isOffline ? WifiOff : AlertCircle;

  return (
    <section
      role="alert"
      data-testid={testId}
      className="flex flex-col items-center justify-center gap-2 rounded-[var(--urqr-radius-lg)] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-4 py-6 text-center text-[var(--urqr-error)]"
    >
      <Icon className="h-6 w-6" aria-hidden="true" />
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-xs leading-relaxed">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="urqr-focus mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-2 text-sm font-semibold text-[var(--urqr-on-primary)]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Try Again</span>
        </button>
      ) : null}
    </section>
  );
}

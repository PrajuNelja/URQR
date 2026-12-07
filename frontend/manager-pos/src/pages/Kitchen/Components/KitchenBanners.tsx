import type { KitchenCancelledAlert } from "../Hooks/kitchenTypes";

export interface KitchenBannersProps {
  isOffline?: boolean;
  isReconnecting?: boolean;
  errorMessage?: string | null;
  onDismissError?: () => void;
  cancelledAlert?: KitchenCancelledAlert | null;
  onDismissCancelledAlert?: () => void;
}

/**
 * Top banner slots for offline/reconnecting state, API/409 conflict errors,
 * and order-cancelled-mid-prep kitchen alerts.
 */
export function KitchenBanners({
  isOffline = false,
  isReconnecting = false,
  errorMessage = null,
  onDismissError,
  cancelledAlert = null,
  onDismissCancelledAlert,
}: KitchenBannersProps) {
  if (!isOffline && !isReconnecting && !errorMessage && !cancelledAlert) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="kitchen-banners">
      {(isOffline || isReconnecting) && (
        <div
          role="status"
          aria-live="polite"
          data-testid="kitchen-connection-banner"
          className="flex items-center justify-between gap-3 px-4 py-3 border bg-[var(--color-warning-bg)] border-[var(--color-warning)] text-[var(--color-warning-text)] rounded-[var(--radius-lg)]"
        >
          <div className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-5 h-5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 8.82a15 15 0 0 1 20 0" />
              <path d="M5 12.86a10 10 0 0 1 14 0" />
              <path d="M8.5 16.43a5 5 0 0 1 7 0" />
              <line x1="12" y1="20" x2="12.01" y2="20" />
            </svg>
            <span className="text-sm font-semibold">
              {isOffline
                ? "Offline mode — kitchen updates will sync automatically once reconnected."
                : "Reconnecting to live kitchen feed..."}
            </span>
          </div>
        </div>
      )}

      {cancelledAlert && (
        <div
          role="alert"
          data-testid="kitchen-cancelled-alert"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border bg-[var(--color-error-bg)] border-[var(--color-error)] text-[var(--color-error)] rounded-[var(--radius-lg)]"
        >
          <div className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-5 h-5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <div className="text-sm">
              <span className="font-bold">
                Order #{cancelledAlert.orderNumber} cancelled mid-prep.
              </span>
              {cancelledAlert.reason ? (
                <span className="ml-2 font-medium">
                  Reason: {cancelledAlert.reason}
                </span>
              ) : null}
            </div>
          </div>

          {onDismissCancelledAlert && (
            <button
              type="button"
              onClick={onDismissCancelledAlert}
              className="min-h-[48px] px-4 text-sm font-semibold border border-[var(--color-error)] bg-[var(--color-surface)] text-[var(--color-error)] rounded-[var(--radius-btn)] hover:bg-[var(--color-error-bg)] transition-colors cursor-pointer"
            >
              Acknowledge
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="kitchen-error-banner"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm font-semibold border bg-[var(--color-error-bg)] border-[var(--color-error)] text-[var(--color-error)] rounded-[var(--radius-lg)]"
        >
          <span>{errorMessage}</span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="min-h-[48px] px-4 text-sm font-semibold border border-[var(--color-error)] bg-[var(--color-surface)] text-[var(--color-error)] rounded-[var(--radius-btn)] hover:bg-[var(--color-error-bg)] transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

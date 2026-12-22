import type { KitchenCancelledAlert } from "../Hooks/kitchenTypes";
import { AlertTriangleIcon, CheckIcon, WifiSignalIcon } from "./KitchenIcons";

export interface KitchenBannersProps {
  isOffline?: boolean;
  isReconnecting?: boolean;
  errorMessage?: string | null;
  onDismissError?: () => void;
  cancelledAlert?: KitchenCancelledAlert | null;
  onDismissCancelledAlert?: () => void;
}

/**
 * Top banner slots styled to match KDS Pure Linen/Ivory cards (`theme.css` tokens,
 * clean left status accent, balanced typography hierarchy, and compact action buttons).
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
    <div className="flex flex-col items-center gap-[6px] shrink-0" data-testid="kitchen-banners">
      {(isOffline || isReconnecting) && (
        <div
          role="status"
          aria-live="polite"
          data-testid="kitchen-connection-banner"
          className="inline-flex w-fit max-w-full flex-wrap items-center justify-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--color-warning-bg)] border border-[var(--color-warning)]/40 text-[var(--color-warning-text)] shadow-2xs"
        >
          <WifiSignalIcon className="w-[12px] h-[12px] shrink-0" />
          <span className="text-[11px] font-semibold leading-tight">
            {isOffline
              ? "Offline mode — kitchen updates will sync automatically once reconnected."
              : "Reconnecting to live kitchen feed..."}
          </span>
        </div>
      )}

      {cancelledAlert && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="kitchen-cancelled-alert"
          className="inline-flex w-fit max-w-full flex-wrap items-center justify-center gap-2 px-3 py-1 rounded-full bg-[var(--color-error-bg)] border border-[var(--color-error)]/45 text-[var(--color-text)] shadow-2xs"
        >
          <AlertTriangleIcon className="w-[13px] h-[13px] text-[var(--color-error)] shrink-0" />
          <span className="text-[11px] font-bold leading-tight text-[var(--color-error)]">
            Order #{cancelledAlert.orderNumber} cancelled mid-prep.
          </span>
          <span className="inline-flex items-center px-[6px] py-[1px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] font-mono text-[9.5px] leading-tight font-semibold tracking-wide uppercase shrink-0">
            P0 · STOP PREP
          </span>
          {cancelledAlert.reason ? (
            <span className="text-[11px] leading-tight text-[var(--color-text-secondary)]">
              <strong className="text-[var(--color-error)]">Reason:</strong>{" "}
              {cancelledAlert.reason}
            </span>
          ) : null}

          {onDismissCancelledAlert && (
            <button
              type="button"
              onClick={onDismissCancelledAlert}
              className="h-[34px] px-[10px] py-0 text-[11px] leading-none font-bold bg-[var(--color-error)] text-[var(--color-on-primary)] hover:opacity-90 rounded-full inline-flex items-center justify-center gap-[4px] active:scale-[0.98] transition-all cursor-pointer shrink-0"
            >
              <CheckIcon className="w-[12px] h-[12px]" />
              <span>Acknowledge &amp; Discard</span>
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="kitchen-error-banner"
          className="inline-flex w-fit max-w-full flex-wrap items-center justify-center gap-2 px-2.5 py-1 rounded-full bg-[var(--color-error-bg)] border border-[var(--color-error)]/45 text-[var(--color-error)] shadow-2xs"
        >
          <AlertTriangleIcon className="w-[13px] h-[13px] shrink-0" />
          <span className="text-[11px] font-semibold leading-tight">
            {errorMessage}
          </span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="h-[22px] px-[8px] py-0 text-[10.5px] leading-none font-bold border border-[var(--color-error)]/50 bg-[var(--color-surface)] text-[var(--color-error)] rounded-full hover:bg-[var(--color-error-bg)] transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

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
 * Top banner slots styled with `theme.css` status tokens & explicit px dimensions.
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
    <div className="flex flex-col gap-[12px]" data-testid="kitchen-banners">
      {(isOffline || isReconnecting) && (
        <div
          role="status"
          aria-live="polite"
          data-testid="kitchen-connection-banner"
          className="flex items-center justify-between gap-[12px] px-[16px] py-[12px] border bg-[var(--color-warning-bg)] border-[var(--color-warning)]/40 text-[var(--color-warning-text)] rounded-[var(--radius-xl,12px)]"
        >
          <div className="flex items-center gap-[12px]">
            <WifiSignalIcon className="w-[20px] h-[20px]" />
            <span className="text-[14px] font-bold">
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
          aria-live="assertive"
          data-testid="kitchen-cancelled-alert"
          className="flex flex-wrap items-center justify-between gap-[12px] px-[16px] py-[12px] border-2 bg-[var(--color-error-bg)] border-[var(--color-error)] text-[var(--color-error)] rounded-[var(--radius-xl,12px)]"
        >
          <div className="flex items-center gap-[12px]">
            <span className="w-[36px] h-[36px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] inline-flex items-center justify-center shrink-0">
              <AlertTriangleIcon className="w-[18px] h-[18px]" />
            </span>
            <div className="flex flex-col gap-[2px] text-[14px]">
              <div className="flex flex-wrap items-center gap-[8px]">
                <span className="font-bold">
                  Order #{cancelledAlert.orderNumber} cancelled mid-prep.
                </span>
                <span className="px-[8px] py-[2px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] font-mono text-[11px] font-semibold uppercase">
                  P0 · STOP PREP
                </span>
              </div>
              {cancelledAlert.reason ? (
                <span className="text-[12px] font-bold text-[var(--color-error)]">
                  {cancelledAlert.reason}
                </span>
              ) : null}
            </div>
          </div>

          {onDismissCancelledAlert && (
            <button
              type="button"
              onClick={onDismissCancelledAlert}
              className="min-h-[44px] px-[16px] py-[8px] text-[13px] font-bold bg-[var(--color-error)] text-[var(--color-on-primary)] hover:opacity-90 rounded-[var(--radius-btn,8px)] inline-flex items-center gap-[6px] transition-opacity cursor-pointer"
            >
              <CheckIcon className="w-[16px] h-[16px]" />
              <span>Acknowledge &amp; Discard</span>
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="kitchen-error-banner"
          className="flex flex-wrap items-center justify-between gap-[12px] px-[16px] py-[12px] text-[14px] font-bold border bg-[var(--color-error-bg)] border-[var(--color-error)]/50 text-[var(--color-error)] rounded-[var(--radius-xl,12px)]"
        >
          <span>{errorMessage}</span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="h-[36px] px-[14px] text-[13px] font-bold border border-[var(--color-error)] bg-[var(--color-surface)] text-[var(--color-error)] rounded-[var(--radius-btn,8px)] hover:bg-[var(--color-error-bg)] transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

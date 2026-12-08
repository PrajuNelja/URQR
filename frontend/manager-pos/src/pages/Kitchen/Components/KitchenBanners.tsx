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
    <div className="flex flex-col gap-[12px] shrink-0" data-testid="kitchen-banners">
      {(isOffline || isReconnecting) && (
        <div
          role="status"
          aria-live="polite"
          data-testid="kitchen-connection-banner"
          className="flex items-center justify-between gap-[16px] px-[16px] py-[12px] rounded-[var(--radius-xl,12px)] bg-[var(--color-warning-bg)] border border-[var(--color-warning)]/40 border-l-4 border-l-[var(--color-warning)] text-[var(--color-warning-text)] shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center gap-[12px] min-w-0">
            <span className="w-[32px] h-[32px] rounded-[8px] bg-[var(--color-surface)] border border-[var(--color-warning)]/30 text-[var(--color-warning-text)] inline-flex items-center justify-center shrink-0">
              <WifiSignalIcon className="w-[16px] h-[16px]" />
            </span>
            <div className="flex flex-col gap-[2px] min-w-0">
              <span className="text-[13px] font-bold leading-[18px]">
                {isOffline
                  ? "Offline mode — kitchen updates will sync automatically once reconnected."
                  : "Reconnecting to live kitchen feed..."}
              </span>
            </div>
          </div>
        </div>
      )}

      {cancelledAlert && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="kitchen-cancelled-alert"
          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-[16px] px-[16px] py-[12px] rounded-[var(--radius-xl,12px)] bg-[var(--color-error-bg)] border border-[var(--color-error)]/45 border-l-4 border-l-[var(--color-error)] text-[var(--color-text)] shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center gap-[12px] min-w-0 flex-1">
            <span className="w-[32px] h-[32px] rounded-[8px] bg-[var(--color-error)] text-[var(--color-on-primary)] inline-flex items-center justify-center shrink-0">
              <AlertTriangleIcon className="w-[16px] h-[16px]" />
            </span>
            <div className="flex flex-col gap-[3px] min-w-0">
              <div className="flex flex-wrap items-center gap-[8px]">
                <span className="text-[14px] font-bold leading-[20px] text-[var(--color-error)]">
                  Order #{cancelledAlert.orderNumber} cancelled mid-prep.
                </span>
                <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] font-mono text-[10px] leading-[14px] font-semibold tracking-wide uppercase shrink-0">
                  P0 · STOP PREP
                </span>
              </div>
              {cancelledAlert.reason ? (
                <p className="text-[12px] leading-[16px] text-[var(--color-text-secondary)]">
                  <span className="font-semibold text-[var(--color-error)]">
                    Reason:
                  </span>{" "}
                  {cancelledAlert.reason}
                </p>
              ) : null}
            </div>
          </div>

          {onDismissCancelledAlert && (
            <button
              type="button"
              onClick={onDismissCancelledAlert}
              className="h-[34px] px-[12px] py-0 text-[12px] leading-none font-bold bg-[var(--color-error)] text-[var(--color-on-primary)] hover:opacity-90 rounded-[var(--radius-btn,8px)] inline-flex items-center justify-center gap-[6px] shadow-[var(--shadow-sm)] active:scale-[0.98] transition-all cursor-pointer shrink-0"
            >
              <CheckIcon className="w-[14px] h-[14px]" />
              <span>Acknowledge &amp; Discard</span>
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="kitchen-error-banner"
          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-[16px] px-[16px] py-[12px] rounded-[var(--radius-xl,12px)] bg-[var(--color-error-bg)] border border-[var(--color-error)]/45 border-l-4 border-l-[var(--color-error)] text-[var(--color-error)] shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center gap-[12px] min-w-0 flex-1">
            <span className="w-[32px] h-[32px] rounded-[8px] bg-[var(--color-surface)] border border-[var(--color-error)]/30 text-[var(--color-error)] inline-flex items-center justify-center shrink-0">
              <AlertTriangleIcon className="w-[16px] h-[16px]" />
            </span>
            <span className="text-[13px] font-bold leading-[18px]">
              {errorMessage}
            </span>
          </div>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="h-[32px] px-[12px] py-0 text-[12px] leading-none font-bold border border-[var(--color-error)]/50 bg-[var(--color-surface)] text-[var(--color-error)] rounded-[var(--radius-btn,8px)] hover:bg-[var(--color-error-bg)] transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import type { KitchenToastState } from "../Hooks/kitchenTypes";
import { CheckCircleIcon, CloseIcon } from "./KitchenIcons";

export interface KitchenToastProps {
  toast: KitchenToastState | null;
  onUndo?: () => void;
  onDismiss?: () => void;
}

/**
 * Live action feedback toast styled with `theme.css` tokens (`--color-text`,
 * `--color-primary`, `--color-on-primary`).
 */
export function KitchenToast({ toast, onUndo, onDismiss }: KitchenToastProps) {
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="kitchen-status-toast"
      className="fixed bottom-6 right-6 z-40 flex items-center gap-2.5 px-4 py-3 rounded-[var(--radius-xl,12px)] bg-[var(--color-text)] text-[var(--color-on-primary)] shadow-[var(--shadow-lg)]"
    >
      <CheckCircleIcon className="w-4 h-4 text-[var(--color-brand-muted)]" />
      <span className="text-sm font-medium">{toast.message}</span>
      {toast.canUndo && onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="ml-2 min-h-[36px] px-3 py-1 rounded-[var(--radius-btn,8px)] bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] text-[var(--color-on-primary)] text-xs font-bold transition-colors cursor-pointer"
        >
          Undo
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss toast"
          onClick={onDismiss}
          className="ml-1 p-1 rounded text-[var(--color-on-primary)]/80 hover:text-[var(--color-on-primary)] cursor-pointer"
        >
          <CloseIcon className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

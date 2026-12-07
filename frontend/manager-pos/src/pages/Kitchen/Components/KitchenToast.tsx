import type { KitchenToastState } from "../Hooks/kitchenTypes";
import { CheckCircleIcon, CloseIcon } from "./KitchenIcons";

export interface KitchenToastProps {
  toast: KitchenToastState | null;
  onUndo?: () => void;
  onDismiss?: () => void;
}

/**
 * Live action feedback toast styled with `theme.css` tokens & explicit px dimensions.
 */
export function KitchenToast({ toast, onUndo, onDismiss }: KitchenToastProps) {
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="kitchen-status-toast"
      className="fixed bottom-[24px] right-[24px] z-40 flex items-center gap-[10px] px-[16px] py-[12px] rounded-[var(--radius-xl,12px)] bg-[var(--color-text)] text-[var(--color-on-primary)] shadow-[var(--shadow-lg)]"
    >
      <CheckCircleIcon className="w-[16px] h-[16px] text-[var(--color-brand-muted)]" />
      <span className="text-[14px] font-medium">{toast.message}</span>
      {toast.canUndo && onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="ml-[8px] h-[32px] px-[12px] py-[4px] rounded-[var(--radius-btn,8px)] bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] text-[var(--color-on-primary)] text-[12px] font-bold transition-colors cursor-pointer"
        >
          Undo
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss toast"
          onClick={onDismiss}
          className="ml-[4px] p-[4px] rounded text-[var(--color-on-primary)]/80 hover:text-[var(--color-on-primary)] cursor-pointer"
        >
          <CloseIcon className="w-[14px] h-[14px]" />
        </button>
      )}
    </div>
  );
}

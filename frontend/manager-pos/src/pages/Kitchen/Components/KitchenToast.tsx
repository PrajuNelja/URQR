import type { KitchenToastState } from "../Hooks/kitchenTypes";

export interface KitchenToastProps {
  toast: KitchenToastState | null;
  onUndo?: () => void;
  onDismiss?: () => void;
}

/**
 * Kitchen status toast notifications are disabled; return null so no bottom toast overlays render.
 */
export const KitchenToast: (props: KitchenToastProps) => null = () => null;

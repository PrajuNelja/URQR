import type { KitchenToast } from "../Types/kitchen";

interface Props {
  toasts: KitchenToast[];
  onDismiss: (id: number) => void;
}

export function ToastViewport(_props: Props) {
  return null;
}

import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import type { KitchenToast } from "../Types/kitchen";

interface Props {
  toasts: KitchenToast[];
  onDismiss: (id: number) => void;
}

export function ToastViewport({ toasts, onDismiss }: Props) {
  return (
    <div className="toast-viewport" aria-live="polite" aria-relevant="additions">
      {toasts.map((toast) => {
        const Icon = toast.type === "success" ? CheckCircle2 : toast.type === "warning" ? TriangleAlert : Info;
        return (
          <div className={"toast toast-" + toast.type} key={toast.id} role="status">
            <Icon size={18} /><span>{toast.message}</span>
            <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification"><X size={15} /></button>
          </div>
        );
      })}
    </div>
  );
}

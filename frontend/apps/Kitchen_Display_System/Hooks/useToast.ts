import { useCallback, useState } from "react";
import type { KitchenToast } from "../Types/kitchen";

let toastSequence = 0;

export function useToast() {
  const [toasts, setToasts] = useState<KitchenToast[]>([]);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: KitchenToast["type"] = "info") => {
      const id = ++toastSequence;
      setToasts((current) => [...current, { id, message, type }].slice(-4));
      window.setTimeout(() => dismissToast(id), 4200);
    },
    [dismissToast],
  );

  return { toasts, showToast, dismissToast };
}

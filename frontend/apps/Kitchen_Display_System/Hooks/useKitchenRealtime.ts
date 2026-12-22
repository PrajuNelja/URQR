import { useEffect, useState } from "react";
import { subscribeKitchenEvents } from "../Services/realtimeService";

export function useKitchenRealtime(enabled: boolean, onEvent: (event?: unknown) => void) {
  const [isRealtimeConnected, setRealtimeConnected] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setRealtimeConnected(false);
      return;
    }
    let cancelled = false;
    let stop: (() => void) | undefined;
    void subscribeKitchenEvents(
      (event) => {
        if (!cancelled) onEvent(event);
      },
      (connected) => {
        if (!cancelled) setRealtimeConnected(connected);
      },
    )
      .then((unsubscribe) => {
        stop = unsubscribe;
        if (cancelled) unsubscribe();
      })
      .catch(() => {
        if (!cancelled) setRealtimeConnected(false);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [enabled, onEvent]);
  return { isRealtimeConnected };
}

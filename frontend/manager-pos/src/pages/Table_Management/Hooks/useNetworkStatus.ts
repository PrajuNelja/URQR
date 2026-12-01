
import { useEffect, useRef, useState } from "react";

const HEALTH_PROBE_URL = "/actuator/health/readiness";
const ONLINE_POLL_MS = 15000;
const OFFLINE_POLL_MS = 5000;

export async function probeBackendHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(HEALTH_PROBE_URL, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function useNetworkStatus(
  enableHealthProbe = import.meta.env.MODE !== "test"
): boolean {
  const [isOnline, setIsOnline] = useState(
    () =>
      typeof navigator !== "undefined"
        ? navigator.onLine
        : true
  );
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | undefined;
    let activeController: AbortController | null = null;

    const applyStatus = (nextOnline: boolean) => {
      if (cancelled) return;
      if (!nextOnline) {
        wasOfflineRef.current = true;
      } else if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        window.dispatchEvent(new CustomEvent("urqr:backend-online"));
      }
      setIsOnline(nextOnline);
    };

    const scheduleNext = (onlineNow: boolean) => {
      if (cancelled || !enableHealthProbe) return;
      if (timerId !== undefined) window.clearTimeout(timerId);
      timerId = window.setTimeout(
        () => void checkStatus(),
        onlineNow ? ONLINE_POLL_MS : OFFLINE_POLL_MS
      );
    };

    const checkStatus = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        applyStatus(false);
        scheduleNext(false);
        return;
      }

      if (!enableHealthProbe) {
        applyStatus(true);
        return;
      }

      activeController?.abort();
      activeController = new AbortController();
      const timeoutId = window.setTimeout(() => activeController?.abort(), 4000);
      const reachable = await probeBackendHealth(activeController.signal);
      window.clearTimeout(timeoutId);

      applyStatus(reachable);
      scheduleNext(reachable);
    };

    const handleStatusEvent = () => {
      void checkStatus();
    };

    window.addEventListener("online", handleStatusEvent);
    window.addEventListener("offline", handleStatusEvent);
    window.addEventListener("focus", handleStatusEvent);

    void checkStatus();

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      activeController?.abort();
      window.removeEventListener("online", handleStatusEvent);
      window.removeEventListener("offline", handleStatusEvent);
      window.removeEventListener("focus", handleStatusEvent);
    };
  }, [enableHealthProbe]);

  return isOnline;
}

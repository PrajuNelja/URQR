
import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../../../lib/bridge/bridgeClient";

const HEALTH_PROBE_PATH = "/actuator/health/readiness";
const DEFAULT_BACKEND_ORIGIN = "http://localhost:8080";
const ONLINE_POLL_MS = 15000;
const OFFLINE_POLL_MS = 5000;

let inFlightProbe: Promise<boolean> | null = null;

/**
 * Resolves the backend readiness probe URL.
 * - `:5173` dev & `:4173` Vite preview use proxied `/actuator/health/readiness` -> `:8080`.
 * - Tauri desktop or explicit `VITE_HEALTH_PROBE_URL` targets the backend origin directly.
 */
export function resolveHealthProbeUrl(): string {
  const explicit = import.meta.env.VITE_HEALTH_PROBE_URL;
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.trim();
  }

  if (isTauriRuntime()) {
    const apiBase = import.meta.env.VITE_API_BASE_URL;
    if (typeof apiBase === "string" && /^https?:\/\//i.test(apiBase)) {
      try {
        return `${new URL(apiBase).origin}${HEALTH_PROBE_PATH}`;
      } catch {
        // Fallback to default backend origin
      }
    }
    return `${DEFAULT_BACKEND_ORIGIN}${HEALTH_PROBE_PATH}`;
  }

  if (typeof window !== "undefined" && window.location?.port) {
    const port = window.location.port;
    if (port === "4173" || port === "5173") {
      return HEALTH_PROBE_PATH;
    }
  }

  return HEALTH_PROBE_PATH;
}

export async function probeBackendHealth(signal?: AbortSignal): Promise<boolean> {
  if (!signal && inFlightProbe) {
    return inFlightProbe;
  }

  const runProbe = async (): Promise<boolean> => {
    try {
      const response = await fetch(resolveHealthProbeUrl(), {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal,
      });

      if (!response.ok) {
        return false;
      }

      const contentType = response.headers?.get?.("content-type") ?? "";
      if (/text\/html/i.test(contentType)) {
        return false;
      }

      if (typeof response.json === "function") {
        try {
          const body = (await response.json()) as { status?: unknown } | null;
          if (body && typeof body.status === "string") {
            return body.status.toUpperCase() === "UP";
          }
        } catch {
          // Allow minimal test mocks without valid JSON bodies
        }
      }

      return true;
    } catch {
      return false;
    }
  };

  if (signal) {
    return runProbe();
  }

  inFlightProbe = runProbe().finally(() => {
    inFlightProbe = null;
  });
  return inFlightProbe;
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

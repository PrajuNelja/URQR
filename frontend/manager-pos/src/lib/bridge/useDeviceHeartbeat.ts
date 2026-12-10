import { useEffect } from "react";
import { useAuthStore } from "../authStore";
import { bridgeClient } from "./bridgeClient";
import {
  DEVICE_HEARTBEAT_INTERVAL_MS,
  sendDeviceHeartbeat,
} from "./deviceHeartbeat";

export interface UseDeviceHeartbeatOptions {
  enabled?: boolean;
  intervalMs?: number;
}

/**
 * Periodically reports terminal & `urqr-bridge` WebSocket health every 30s
 * while authenticated. Silent on failure.
 */
export function useDeviceHeartbeat({
  enabled = import.meta.env.MODE !== "test",
  intervalMs = DEVICE_HEARTBEAT_INTERVAL_MS,
}: UseDeviceHeartbeatOptions = {}): void {
  const accessToken = useAuthStore((state) => state.accessToken);

  useEffect(() => {
    if (!enabled || !accessToken) {
      return;
    }

    const controller = new AbortController();
    const report = () => {
      void sendDeviceHeartbeat(bridgeClient.getState(), controller.signal);
    };

    report();
    const timer = window.setInterval(report, Math.max(1000, intervalMs));

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [accessToken, enabled, intervalMs]);
}

import axios from "axios";
import {
  DeviceHeartbeatSchema,
  type BridgeHealthStatus,
  type DeviceHeartbeat,
  type PrinterHealthStatus,
} from "@urqr/types";
import { apiClient } from "../apiClient";
import { useAuthStore } from "../authStore";
import {
  bridgeClient,
  isTauriRuntime,
  type BridgeConnectionStatus,
  type BridgePrinterStatus,
  type BridgeState,
} from "./bridgeClient";

export const DEVICE_HEARTBEAT_INTERVAL_MS = 30_000;
export const DEVICE_ID_STORAGE_KEY = "urqr:device-id";
export const TERMINAL_LABEL_STORAGE_KEY = "urqr:terminal-label";

function createFallbackDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") {
    return "pos-terminal-ssr";
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim();
    if (existing) {
      return existing;
    }
    const generated = createFallbackDeviceId();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return createFallbackDeviceId();
  }
}

export function getTerminalLabel(): string {
  if (typeof window !== "undefined") {
    try {
      const configured = window.localStorage
        .getItem(TERMINAL_LABEL_STORAGE_KEY)
        ?.trim();
      if (configured) {
        return configured;
      }
    } catch {
      // Ignore storage read failures
    }
  }
  return isTauriRuntime() ? "Tauri Counter Terminal" : "Counter POS";
}

function mapBridgeStatus(status: BridgeConnectionStatus): BridgeHealthStatus {
  switch (status) {
    case "CONNECTED":
      return "ONLINE";
    case "CONNECTING":
      return "DEGRADED";
    case "DISCONNECTED":
    case "ERROR":
      return "OFFLINE";
    default:
      return "UNKNOWN";
  }
}

function mapPrinterStatus(
  status: BridgePrinterStatus | null,
): PrinterHealthStatus {
  switch (status) {
    case "PRINTER_READY":
    case "PAPER_OUT":
    case "PRINTER_OFFLINE":
    case "PRINTING":
    case "PRINT_ERROR":
      return status;
    case "COVER_OPEN":
      return "PRINT_ERROR";
    default:
      return "UNKNOWN";
  }
}

export function buildDeviceHeartbeatPayload(
  bridgeState: BridgeState = bridgeClient.getState(),
): DeviceHeartbeat {
  const authState = useAuthStore.getState();
  const tenantId =
    authState.tenantId ??
    (typeof window !== "undefined"
      ? window.localStorage.getItem("tenant_id")
      : null);

  return DeviceHeartbeatSchema.parse({
    hotelId: tenantId || null,
    deviceId: getOrCreateDeviceId(),
    terminalLabel: getTerminalLabel(),
    deviceType: "POS_TERMINAL",
    bridgeOnline: bridgeState.isOnline,
    bridgeStatus: mapBridgeStatus(bridgeState.status),
    printerStatus: mapPrinterStatus(bridgeState.printerStatus),
    latencyMs:
      Number.isFinite(bridgeState.latencyMs) && bridgeState.latencyMs > 0
        ? Math.round(bridgeState.latencyMs)
        : null,
    lastSeenAt: new Date().toISOString(),
  });
}

function resolveAccessToken(): string | null {
  const storeToken = useAuthStore.getState().accessToken;
  if (storeToken) return storeToken;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem("access_token");
  } catch {
    return null;
  }
}

/**
 * Reports terminal & `urqr-bridge` WebSocket online state to `POST /api/v1/devices/heartbeat`.
 * Never throws or triggers auth logout/toast notifications on failure.
 */
export async function sendDeviceHeartbeat(
  bridgeState: BridgeState = bridgeClient.getState(),
  signal?: AbortSignal,
): Promise<boolean> {
  const accessToken = resolveAccessToken();
  if (!accessToken) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }

  try {
    const payload = buildDeviceHeartbeatPayload(bridgeState);
    const baseURL = (
      apiClient.defaults.baseURL || "http://localhost:8080/api/v1"
    ).replace(/\/+$/, "");
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
    if (payload.hotelId) {
      headers["X-Tenant-ID"] = payload.hotelId;
    }

    await axios.post(
      `${baseURL}/devices/heartbeat`,
      {
        ...payload,
        label: payload.terminalLabel,
        appVersion: payload.appVersion ?? "1.0.0",
      },
      {
        headers,
        timeout: 5000,
        signal,
      },
    );
    return true;
  } catch {
    // Heartbeat failures must remain silent and never block POS billing.
    return false;
  }
}

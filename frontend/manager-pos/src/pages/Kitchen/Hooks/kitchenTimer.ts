import type { KitchenTimerSeverity } from "./kitchenTypes";

export const GREEN_MAX_SECONDS = 5 * 60;
export const AMBER_MAX_SECONDS = 12 * 60;

export interface KitchenTimerEvaluation {
  elapsedSeconds: number;
  formatted: string;
  severity: KitchenTimerSeverity;
  statusLabel: string;
}

/**
 * Computes non-negative elapsed seconds between `createdAt` and `nowMs`.
 */
export function getElapsedSeconds(
  createdAt: string | number | Date,
  nowMs: number = Date.now(),
): number {
  const createdMs =
    createdAt instanceof Date
      ? createdAt.getTime()
      : typeof createdAt === "number"
        ? createdAt
        : Date.parse(createdAt);

  if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs)) {
    return 0;
  }

  return Math.max(0, Math.floor((nowMs - createdMs) / 1000));
}

/**
 * Formats elapsed seconds as `MM:SS` (or `HH:MM:SS` once >= 1 hour).
 */
export function formatElapsedTimer(elapsedSeconds: number): string {
  const safeSeconds =
    Number.isFinite(elapsedSeconds) && elapsedSeconds > 0
      ? Math.floor(elapsedSeconds)
      : 0;

  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const pad = (value: number) => String(value).padStart(2, "0");

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }

  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Classifies elapsed wait time:
 * - 0–5m (<= 300s): green
 * - 5–12m (301–720s): amber
 * - >12m (> 720s): red
 */
export function classifyTimerThreshold(
  elapsedSeconds: number,
): KitchenTimerSeverity {
  const safeSeconds =
    Number.isFinite(elapsedSeconds) && elapsedSeconds > 0
      ? Math.floor(elapsedSeconds)
      : 0;

  if (safeSeconds <= GREEN_MAX_SECONDS) {
    return "green";
  }

  if (safeSeconds <= AMBER_MAX_SECONDS) {
    return "amber";
  }

  return "red";
}

/**
 * Returns formatted duration and threshold metadata for a kitchen ticket.
 */
export function evaluateKitchenTimer(
  createdAt: string | number | Date,
  nowMs: number = Date.now(),
): KitchenTimerEvaluation {
  const elapsedSeconds = getElapsedSeconds(createdAt, nowMs);
  const severity = classifyTimerThreshold(elapsedSeconds);
  const formatted = formatElapsedTimer(elapsedSeconds);

  const statusLabel =
    severity === "green"
      ? "On time"
      : severity === "amber"
        ? "Attention needed"
        : "Overdue";

  return {
    elapsedSeconds,
    formatted,
    severity,
    statusLabel,
  };
}

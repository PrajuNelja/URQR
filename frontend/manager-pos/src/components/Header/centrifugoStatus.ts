import type { CentrifugoStatus } from "../../lib/centrifugo/centrifugoStore";

export type CentrifugoStatusTone = "ready" | "warning" | "disconnected";

export interface CentrifugoStatusPresentation {
  label: string;
  tone: CentrifugoStatusTone;
  tooltip: string;
}

export function getCentrifugoStatusPresentation(
  status: CentrifugoStatus,
): CentrifugoStatusPresentation {
  switch (status) {
    case "connected":
      return {
        label: "Live Sync",
        tone: "ready",
        tooltip: "Real-time sync connected — live order and table updates active",
      };
    case "connecting":
      return {
        label: "Reconnecting",
        tone: "warning",
        tooltip: "Real-time sync reconnecting — attempting to restore live updates",
      };
    case "disconnected":
    default:
      return {
        label: "Sync Disconnected",
        tone: "disconnected",
        tooltip: "Real-time sync disconnected — live updates paused, check connection",
      };
  }
}

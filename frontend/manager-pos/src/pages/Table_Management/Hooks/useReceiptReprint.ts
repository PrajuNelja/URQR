import { useCallback, useState } from "react";
import { useNotification } from "../../../components/Notification/useNotification";
import { useAuthStore } from "../../../lib/authStore";
import { bridgeClient, isTauriRuntime } from "../../../lib/bridge/bridgeClient";
import { serializeReceiptForBridge } from "../../../lib/bridge/printPayload";
import type { ReceiptData } from "../Types/billing.types";
import { useBridgeHeartbeat } from "./useBridgeHeartbeat";

// Shared across the Billing page and receipt modal in this renderer.
let reprintInFlight = false;

export type ReprintResult = "accepted" | "queued" | "failed" | "busy";

export interface ReprintFeedback {
  kind: "success" | "info" | "error";
  message: string;
}

export function useReceiptReprint() {
  const { printReceipt } = useBridgeHeartbeat(false);
  const { success, error, info } = useNotification();
  const [isPrinting, setIsPrinting] = useState(false);
  const [reprintFeedback, setReprintFeedback] = useState<ReprintFeedback | null>(null);
  const accessToken = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.tenantId);
  const userId = useAuthStore((state) => state.user?.id);

  const reprintReceipt = useCallback(async (
    receipt: ReceiptData | null,
    requireConfirmed = true,
    options?: { onBrowserPrintFallback?: () => boolean },
  ): Promise<ReprintResult> => {
    if (reprintInFlight) return "busy";

    if (!receipt || (requireConfirmed && !receipt.backendReceipt)) {
      const msg = "No completed receipt available in this session.";
      setReprintFeedback({ kind: "info", message: msg });
      info(msg);
      return "failed";
    }

    const session = useAuthStore.getState();
    if (!accessToken || !tenantId ||
        session.accessToken !== accessToken ||
        session.tenantId !== tenantId ||
        session.user?.id !== userId) {
      const msg = "An authenticated session is required to reprint a receipt.";
      setReprintFeedback({ kind: "error", message: msg });
      error(msg);
      return "failed";
    }

    reprintInFlight = true;
    setIsPrinting(true);
    setReprintFeedback(null);
    try {
      const request = serializeReceiptForBridge(receipt, session.tenantId);
      const isLocalBrowser =
        import.meta.env.MODE !== "test" &&
        typeof window !== "undefined" &&
        (Boolean(import.meta.env.VITE_BRIDGE_WS_URL) ||
          window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1");
      if (isTauriRuntime() || isLocalBrowser) {
        await bridgeClient.connect();
      }

      const current = useAuthStore.getState();
      if (current.accessToken !== session.accessToken ||
          current.tenantId !== session.tenantId ||
          current.user?.id !== session.user?.id) {
        throw new Error("Session changed before printing. Reopen the receipt.");
      }

      const response = await printReceipt(
        { ...request, action: "reprint", openCashDrawer: false },
        performance.now(),
      );

      if (!response.success) {
        const msg = `Receipt reprint failed: ${response.message ?? response.status}. Check the printer before retrying.`;
        setReprintFeedback({ kind: "error", message: msg });
        error(msg);
        return "failed";
      }

      if (["SPOOLED", "PRINTING"].includes(response.status.toUpperCase())) {
        const msg = "Receipt reprint queued.";
        setReprintFeedback({ kind: "info", message: msg });
        info(msg);
        return "queued";
      }

      const msg = "Receipt reprint accepted by the bridge.";
      setReprintFeedback({ kind: "success", message: msg });
      success(msg);
      return "accepted";
    } catch (cause) {
      if (
        typeof options?.onBrowserPrintFallback === "function" &&
        !isTauriRuntime() &&
        import.meta.env.MODE !== "test" &&
        options.onBrowserPrintFallback()
      ) {
        const msg = "Opened browser print dialog for receipt.";
        setReprintFeedback({ kind: "info", message: msg });
        info(msg);
        return "accepted";
      }
      const message = cause instanceof Error ? cause.message : "Unknown bridge error";
      const errMsg = `Receipt reprint failed: ${message}`;
      setReprintFeedback({ kind: "error", message: errMsg });
      error(errMsg);
      return "failed";
    } finally {
      reprintInFlight = false;
      setIsPrinting(false);
    }
  }, [accessToken, tenantId, userId, printReceipt, success, error, info]);

  const clearReprintFeedback = useCallback(() => {
    setReprintFeedback(null);
  }, []);

  return { isPrinting, reprintReceipt, reprintFeedback, clearReprintFeedback };
}

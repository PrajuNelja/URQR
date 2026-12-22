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

export function useReceiptReprint() {
  const { printReceipt } = useBridgeHeartbeat(false);
  const { success, error, info } = useNotification();
  const [isPrinting, setIsPrinting] = useState(false);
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
      info("No completed receipt available in this session.");
      return "failed";
    }

    const session = useAuthStore.getState();
    if (!accessToken || !tenantId ||
        session.accessToken !== accessToken ||
        session.tenantId !== tenantId ||
        session.user?.id !== userId) {
      error("An authenticated session is required to reprint a receipt.");
      return "failed";
    }

    reprintInFlight = true;
    setIsPrinting(true);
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
        error(`Receipt reprint failed: ${response.message ?? response.status}. Check the printer before retrying.`);
        return "failed";
      }

      if (["SPOOLED", "PRINTING"].includes(response.status.toUpperCase())) {
        info("Receipt reprint queued.");
        return "queued";
      }

      success("Receipt reprint accepted by the bridge.");
      return "accepted";
    } catch (cause) {
      if (
        typeof options?.onBrowserPrintFallback === "function" &&
        !isTauriRuntime() &&
        import.meta.env.MODE !== "test" &&
        options.onBrowserPrintFallback()
      ) {
        info("Opened browser print dialog for receipt.");
        return "accepted";
      }
      const message = cause instanceof Error ? cause.message : "Unknown bridge error";
      error(`Receipt reprint failed: ${message}`);
      return "failed";
    } finally {
      reprintInFlight = false;
      setIsPrinting(false);
    }
  }, [accessToken, tenantId, userId, printReceipt, success, error, info]);

  return { isPrinting, reprintReceipt };
}

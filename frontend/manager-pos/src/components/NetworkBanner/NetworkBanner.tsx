import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, Printer, RefreshCw, WifiOff, X } from "lucide-react";
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";
import { useBridgeHeartbeat } from "../../pages/Table_Management/Hooks/useBridgeHeartbeat";
import { useAuthStore } from "../../lib/authStore";
import { getOfflineOrders } from "../../lib/indexedDB/offlineOrderStorage";
import type { OfflineOrderRecord } from "../../lib/indexedDB/posDatabase";
import { getOfflineQueueStoreId } from "../../pages/Table_Management/Hooks/useOfflineOrderReplay";
import type { BridgePrinterStatus } from "../../lib/bridge/bridgeClient";

export interface NetworkBannerProps {
  pendingSyncCount?: number;
  className?: string;
}

interface QueueStatus {
  storeId: string;
  orders: OfflineOrderRecord[];
  pending: number;
  failed: number;
  unavailable: boolean;
}

const QUEUE_REFRESH_MS = 1000;

const FAULTY_PRINTER_STATUSES = new Set<BridgePrinterStatus>([
  "PRINTER_OFFLINE",
  "PAPER_OUT",
  "COVER_OPEN",
  "PRINT_ERROR",
]);

function formatPrinterIssue(printerStatus: BridgePrinterStatus | null): string | null {
  switch (printerStatus) {
    case "PRINTER_OFFLINE":
      return "Thermal printer offline";
    case "PAPER_OUT":
      return "Thermal printer paper out";
    case "COVER_OPEN":
      return "Thermal printer cover open";
    case "PRINT_ERROR":
      return "Thermal printer error";
    default:
      return null;
  }
}

export function NetworkBanner({
  pendingSyncCount,
  className = "",
}: NetworkBannerProps = {}) {
  const tenantId = useAuthStore((state) => state.tenantId);
  const token = useAuthStore((state) => state.accessToken);
  const isOnline = useNetworkStatus(
    import.meta.env.MODE !== "test" && Boolean(token && tenantId),
  );
  const storeId = getOfflineQueueStoreId(tenantId, token);
  const bridge = useBridgeHeartbeat(false);

  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  useEffect(() => {
    if (!storeId) {
      return;
    }

    let cancelled = false;
    let loading = false;

    const refreshQueue = async () => {
      if (cancelled || loading) return;
      loading = true;

      try {
        const orders = await getOfflineOrders(storeId);
        if (cancelled) return;

        const pending = orders.filter(
          (order) => order.status === "pending" || order.status === "syncing",
        ).length;
        const failed = orders.filter((order) => order.status === "failed").length;

        setQueueStatus({
          storeId,
          orders,
          pending,
          failed,
          unavailable: false,
        });
      } catch (error) {
        if (cancelled) return;
        if (import.meta.env.DEV) {
          console.error("[NETWORK BANNER] Unable to read offline orders:", error);
        }
        setQueueStatus({
          storeId,
          orders: [],
          pending: 0,
          failed: 0,
          unavailable: true,
        });
      } finally {
        loading = false;
      }
    };

    void refreshQueue();
    const handleRefresh = () => {
      void refreshQueue();
    };

    const timer = window.setInterval(handleRefresh, QUEUE_REFRESH_MS);
    window.addEventListener("focus", handleRefresh);
    window.addEventListener("online", handleRefresh);
    window.addEventListener("offline", handleRefresh);
    window.addEventListener("urqr:backend-online", handleRefresh);
    window.addEventListener("urqr:offline-queue-updated", handleRefresh);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", handleRefresh);
      window.removeEventListener("online", handleRefresh);
      window.removeEventListener("offline", handleRefresh);
      window.removeEventListener("urqr:backend-online", handleRefresh);
      window.removeEventListener("urqr:offline-queue-updated", handleRefresh);
    };
  }, [storeId]);

  useEffect(() => {
    if (!diagnosticsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDiagnosticsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [diagnosticsOpen]);

  const currentQueue =
    storeId && queueStatus?.storeId === storeId ? queueStatus : null;

  const livePending = currentQueue?.pending ?? 0;
  const effectivePending =
    pendingSyncCount !== undefined
      ? Math.max(livePending, pendingSyncCount)
      : livePending;
  const failed = currentQueue?.failed ?? 0;
  const unavailable = currentQueue?.unavailable ?? false;
  const queueReady = currentQueue !== null && !unavailable;

  const printerFaultLabel = formatPrinterIssue(bridge.printerStatus);
  const hasPrinterIssue =
    (bridge.printerStatus !== null &&
      FAULTY_PRINTER_STATUSES.has(bridge.printerStatus)) ||
    bridge.status === "ERROR";

  const orderLabel = (count: number) => (count === 1 ? "order" : "orders");

  const isVisible = !(
    isOnline &&
    effectivePending === 0 &&
    failed === 0 &&
    !unavailable &&
    !hasPrinterIssue
  );
  const bannerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (!isVisible) {
      root.style.removeProperty("--pos-network-banner-height");
      return;
    }

    const updateHeight = () => {
      const measured = bannerRef.current?.getBoundingClientRect().height ?? 0;
      root.style.setProperty(
        "--pos-network-banner-height",
        `${measured > 0 ? measured : 36}px`,
      );
    };

    updateHeight();

    const observer =
      typeof ResizeObserver === "undefined" || !bannerRef.current
        ? undefined
        : new ResizeObserver(updateHeight);
    if (bannerRef.current) {
      observer?.observe(bannerRef.current);
    }

    return () => {
      observer?.disconnect();
      root.style.removeProperty("--pos-network-banner-height");
    };
  }, [isVisible]);

  if (!isVisible && !diagnosticsOpen) {
    return null;
  }

  const isOffline = !isOnline;
  const bannerColor =
    isOffline || failed > 0 || hasPrinterIssue
      ? "bg-error text-white"
      : "bg-amber-600 text-white";

  const queuedItems = (currentQueue?.orders ?? []).filter(
    (item) => item.status !== "synced",
  );

  return (
    <>
      {isVisible && (
        <div
          ref={bannerRef}
          className="fixed top-0 left-0 right-0 z-[9999] flex justify-center py-0.5 px-2 pointer-events-none"
        >
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="network-banner"
            data-online={isOnline ? "true" : "false"}
            className={`urqr-network-banner pointer-events-auto inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full ${bannerColor} py-0.5 px-2.5 text-[10px] sm:text-[11px] font-semibold leading-tight shadow-sm ${className}`.trim()}
          >
            {isOffline ? (
              <WifiOff size={12} aria-hidden="true" className="shrink-0" />
            ) : hasPrinterIssue ? (
              <Printer size={12} aria-hidden="true" className="shrink-0" />
            ) : failed > 0 || unavailable ? (
              <AlertCircle size={12} aria-hidden="true" className="shrink-0" />
            ) : (
              <RefreshCw size={12} aria-hidden="true" className="shrink-0" />
            )}

            {unavailable ? (
              <span>Offline queue status unavailable</span>
            ) : queueReady || pendingSyncCount !== undefined ? (
              <>
                {(isOffline || effectivePending > 0) && (
                  <span>
                    {isOnline ? "Online" : "Offline"}
                    {" — "}
                    {effectivePending} {orderLabel(effectivePending)} pending sync
                  </span>
                )}

                {failed > 0 && (
                  <span>
                    {failed} {orderLabel(failed)} — Failed Sync
                  </span>
                )}
              </>
            ) : (
              <span>Offline — checking queue status</span>
            )}

            {hasPrinterIssue && (
              <span data-testid="network-banner-printer-alert">
                {printerFaultLabel ||
                  bridge.lastMessage ||
                  "Printer bridge error — verify thermal printer"}
              </span>
            )}

            {effectivePending > 0 && (
              <span
                data-testid="network-banner-pending-sync"
                className="urqr-network-banner__pending-badge inline-flex items-center gap-1 px-1.5 py-0 rounded-full text-[10px] font-bold bg-white/20 text-white border border-white/30"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"
                  aria-hidden="true"
                />
                <span>{effectivePending} pending sync</span>
              </span>
            )}

            {isOffline && (
              <span className="font-normal">
                {typeof window !== "undefined" &&
                window.location?.pathname?.startsWith("/waiter")
                  ? "Orders & payments paused until reconnected."
                  : "Cash orders can be saved locally."}
              </span>
            )}

            <button
              type="button"
              data-testid="network-banner-diagnostics-btn"
              onClick={() => setDiagnosticsOpen(true)}
              className="ml-0.5 px-1.5 py-0 rounded-full bg-white/20 hover:bg-white/30 border border-white/40 text-[10px] font-bold text-white cursor-pointer"
            >
              Diagnostics
            </button>
          </div>
        </div>
      )}

      {diagnosticsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cashier Bridge and Offline Queue Diagnostics"
          data-testid="cashier-diagnostics-modal"
          className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#E4D8C3] bg-[#FFFDF8] text-[#3B2A1E] p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E4D8C3] pb-3">
              <div>
                <h2 className="text-base font-bold">
                  Cashier Bridge &amp; Offline Sync Diagnostics
                </h2>
                <p className="text-xs text-[#7A6A5A]">
                  Thermal printer status, local queue items &amp; manual recovery controls
                </p>
              </div>
              <button
                type="button"
                aria-label="Close diagnostics"
                onClick={() => setDiagnosticsOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#FAF3E6] cursor-pointer"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-[#E4D8C3] bg-[#FAF3E6] p-3 text-xs flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-bold">urqr-bridge WebSocket</span>
                <span className="font-mono font-bold">
                  {bridge.status}
                  {bridge.latencyMs > 0 ? ` (${bridge.latencyMs}ms)` : ""}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold">Thermal Printer</span>
                <span
                  data-testid="diagnostics-printer-status"
                  className="font-mono font-bold"
                >
                  {bridge.printerStatus ?? "UNKNOWN"}
                </span>
              </div>
              {bridge.lastMessage && (
                <p className="text-[11px] text-[#7A6A5A]">{bridge.lastMessage}</p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => bridge.manualPing()}
                  className="px-2.5 py-1 rounded border border-[#D9CDB8] bg-white text-[11px] font-bold cursor-pointer"
                >
                  Ping Bridge
                </button>
                <button
                  type="button"
                  onClick={() => bridge.reconnect()}
                  className="px-2.5 py-1 rounded bg-[#5C3D26] text-white text-[11px] font-bold cursor-pointer"
                >
                  Reconnect Printer Bridge
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A6A5A]">
                  Queued &amp; Failed Offline Orders ({queuedItems.length})
                </h3>
                <button
                  type="button"
                  data-testid="diagnostics-retry-sync-btn"
                  disabled={!isOnline}
                  onClick={() => {
                    window.dispatchEvent(new Event("urqr:backend-online"));
                  }}
                  className="px-2.5 py-1 rounded bg-[#3F6B3A] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                >
                  Retry Queue Sync
                </button>
              </div>

              {queuedItems.length === 0 ? (
                <p className="text-xs text-[#7A6A5A] rounded-lg border border-dashed border-[#E4D8C3] p-3 text-center">
                  No pending or failed offline orders in local storage.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-[#E4D8C3] rounded-xl border border-[#E4D8C3] bg-white">
                  {queuedItems.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`diagnostics-queue-item-${item.id}`}
                      className="p-2.5 text-xs flex flex-col gap-0.5"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="font-mono">{item.id}</span>
                        <span
                          className={
                            item.status === "failed"
                              ? "text-[#B91C1C]"
                              : "text-amber-700"
                          }
                        >
                          {item.status.toUpperCase()} · retries: {item.retryCount}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#7A6A5A]">
                        Amount: ₹{(item.payablePaise / 100).toFixed(2)} · Key:{" "}
                        {item.idempotencyKey}
                      </p>
                      {item.lastError && (
                        <p className="text-[11px] font-semibold text-[#B91C1C]">
                          {item.lastError}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

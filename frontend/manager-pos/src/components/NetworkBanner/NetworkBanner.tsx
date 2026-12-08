import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, RefreshCw, WifiOff } from "lucide-react";
import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";
import { useAuthStore } from "../../lib/authStore";
import { getOfflineOrders } from "../../lib/indexedDB/offlineOrderStorage";
import { getOfflineQueueStoreId } from "../../pages/Table_Management/Hooks/useOfflineOrderReplay";

export interface NetworkBannerProps {
  pendingSyncCount?: number;
  className?: string;
}

interface QueueStatus {
  storeId: string;
  pending: number;
  failed: number;
  unavailable: boolean;
}

const QUEUE_REFRESH_MS = 1000;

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

  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);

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

  const orderLabel = (count: number) => (count === 1 ? "order" : "orders");

  const isVisible = !(isOnline && effectivePending === 0 && failed === 0 && !unavailable);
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

  if (!isVisible) {
    return null;
  }

  const isOffline = !isOnline;
  const bannerColor =
    isOffline || failed > 0
      ? "bg-error text-white"
      : "bg-amber-600 text-white";

  return (
    <div
      ref={bannerRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="network-banner"
      data-online={isOnline ? "true" : "false"}
      className={`urqr-network-banner fixed top-0 left-0 right-0 z-[9999] flex flex-wrap items-center justify-center gap-2.5 ${bannerColor} py-2 px-4 text-xs sm:text-sm font-bold shadow-md ${className}`.trim()}
    >
      {isOffline ? (
        <WifiOff size={16} aria-hidden="true" className="shrink-0" />
      ) : failed > 0 || unavailable ? (
        <AlertCircle size={16} aria-hidden="true" className="shrink-0" />
      ) : (
        <RefreshCw size={16} aria-hidden="true" className="shrink-0" />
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

      {effectivePending > 0 && (
        <span
          data-testid="network-banner-pending-sync"
          className="urqr-network-banner__pending-badge inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/20 text-white border border-white/30"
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
          Cash orders can be saved locally.
        </span>
      )}
    </div>
  );
}

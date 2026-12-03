import { useEffect, useState } from "react";

import {
  WifiOff,
  RefreshCw,
  AlertCircle,
} from "lucide-react";

import { useNetworkStatus } from "../../pages/Table_Management/Hooks/useNetworkStatus";

import { useAuthStore } from "../../lib/authStore";

import { getOfflineOrders } from "../../lib/indexedDB/offlineOrderStorage";

import { getOfflineQueueStoreId } from "../../pages/Table_Management/Hooks/useOfflineOrderReplay";

interface QueueStatus {
  storeId: string;
  pending: number;
  failed: number;
  unavailable: boolean;
}

const QUEUE_REFRESH_MS = 1000;

export function NetworkBanner() {
  const isOnline = useNetworkStatus();

  const tenantId = useAuthStore(
    (state) => state.tenantId,
  );

  const token = useAuthStore(
    (state) => state.accessToken,
  );

  const storeId = getOfflineQueueStoreId(
    tenantId,
    token,
  );

  const [queueStatus, setQueueStatus] =
    useState<QueueStatus | null>(null);

  // ==========================================
  // REFRESH OFFLINE ORDER COUNTS
  // ==========================================

  useEffect(() => {
    if (!storeId) {
      setQueueStatus(null);
      return;
    }

    let cancelled = false;
    let loading = false;

    const refreshQueue = async () => {
      if (cancelled || loading) return;

      loading = true;

      try {
        const orders =
          await getOfflineOrders(storeId);

        if (cancelled) return;

        const pending = orders.filter(
          (order) =>
            order.status === "pending" ||
            order.status === "syncing",
        ).length;

        const failed = orders.filter(
          (order) =>
            order.status === "failed",
        ).length;

        setQueueStatus({
          storeId,
          pending,
          failed,
          unavailable: false,
        });
      } catch (error) {
        if (cancelled) return;

        console.error(
          "[NETWORK BANNER] Unable to read offline orders:",
          error,
        );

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

    const timer = window.setInterval(
      handleRefresh,
      QUEUE_REFRESH_MS,
    );

    window.addEventListener(
      "focus",
      handleRefresh,
    );

    window.addEventListener(
      "online",
      handleRefresh,
    );

    window.addEventListener(
      "offline",
      handleRefresh,
    );

    window.addEventListener(
      "urqr:backend-online",
      handleRefresh,
    );

    return () => {
      cancelled = true;

      window.clearInterval(timer);

      window.removeEventListener(
        "focus",
        handleRefresh,
      );

      window.removeEventListener(
        "online",
        handleRefresh,
      );

      window.removeEventListener(
        "offline",
        handleRefresh,
      );

      window.removeEventListener(
        "urqr:backend-online",
        handleRefresh,
      );
    };
  }, [storeId]);

  // ==========================================
  // CURRENT CASHIER QUEUE
  // ==========================================

  const currentQueue =
    storeId && queueStatus?.storeId === storeId
      ? queueStatus
      : null;

  const pending = currentQueue?.pending ?? 0;

  const failed = currentQueue?.failed ?? 0;

  const unavailable =
    currentQueue?.unavailable ?? false;

  const queueReady =
    currentQueue !== null && !unavailable;

  const orderLabel = (count: number) =>
    count === 1 ? "order" : "orders";

  // ==========================================
  // HIDE WHEN ONLINE AND NO PENDING ORDERS
  // ==========================================

  if (
    isOnline &&
    pending === 0 &&
    failed === 0 &&
    !unavailable
  ) {
    return null;
  }

  const bannerColor =
    !isOnline || failed > 0
      ? "bg-error"
      : "bg-amber-600";

  // ==========================================
  // NETWORK BANNER UI
  // ==========================================

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`fixed top-0 left-0 right-0 z-[9999]
        flex flex-wrap items-center justify-center gap-2
        ${bannerColor}
        text-white py-2 px-4 text-sm font-bold shadow-md`}
    >
      {!isOnline ? (
        <WifiOff
          size={16}
          aria-hidden="true"
          className="shrink-0"
        />
      ) : failed > 0 || unavailable ? (
        <AlertCircle
          size={16}
          aria-hidden="true"
          className="shrink-0"
        />
      ) : (
        <RefreshCw
          size={16}
          aria-hidden="true"
          className="shrink-0"
        />
      )}

      {unavailable ? (
        <span>
          Offline queue status unavailable
        </span>
      ) : queueReady ? (
        <>
          {(!isOnline || pending > 0) && (
            <span>
              {isOnline ? "Online" : "Offline"}
              {" — "}
              {pending} {orderLabel(pending)} pending sync
            </span>
          )}

          {failed > 0 && (
            <span>
              {failed} {orderLabel(failed)} — Failed Sync
            </span>
          )}
        </>
      ) : (
        <span>
          Offline — checking queue status
        </span>
      )}

      {!isOnline && (
        <span className="font-normal">
          Cash orders can be saved locally.
        </span>
      )}
    </div>
  );
}
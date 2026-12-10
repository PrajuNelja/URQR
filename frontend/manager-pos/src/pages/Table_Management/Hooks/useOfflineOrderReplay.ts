import { useEffect } from "react";
import { isAxiosError } from "axios";
import { useAuthStore } from "../../../lib/authStore";
import { decodeJWT } from "../../../lib/jwt";
import { getOfflineOrders, updateOfflineOrderStatus } from "../../../lib/indexedDB/offlineOrderStorage";
import type { OrderPayload } from "../Components/Billing/orderApi";
import { isTauriRuntime } from "../../../lib/bridge/bridgeClient";

export function isLiveOrderMode(): boolean {
  return !import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCKS !== "true" || isTauriRuntime();
}

// Match the backend idempotency scope: hotel_id + uid. Never use username
// or a tenant-only queue for live replay. Keep legacy records untouched.
export function getOfflineQueueStoreId(tenantId: string | null, token: string | null): string | null {
  if (!tenantId || !token) return null;
  if (!isLiveOrderMode()) return `mock:orders-v2:${tenantId}`;
  const claims = decodeJWT(token);
  if (!claims || claims.hotel_id !== tenantId || typeof claims.uid !== "string" || !claims.uid.trim()) return null;
  return `live:orders-v3:${encodeURIComponent(tenantId)}:${encodeURIComponent(claims.uid)}`;
}

// No HTTP response means the outcome is unknown, not that payment failed.
export function isOrderTransportFailure(error: unknown): boolean {
  return isAxiosError(error) && !error.response &&
    error.config?.method?.toLowerCase() === "post" &&
    error.config?.url === "/orders" &&
    ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(error.code ?? "");
}

// Day 10: distinguish permanent order failures from temporary or uncertain outcomes.
export function classifyOfflineReplayFailure(error: unknown): {
  status: "pending" | "failed";
  lastError: string;
  continueQueue: boolean;
} {
  if (isOrderTransportFailure(error)) {
    return { status: "pending", lastError: "Order outcome unknown; retry with original key.", continueQueue: false };
  }
  if (isAxiosError(error) && error.response) {
    const { status, data } = error.response;
    const code = typeof data?.code === "string" ? data.code : "";
    const message = typeof data?.message === "string" ? data.message : `HTTP ${status}`;
    if ([401, 403, 429].includes(status) || (status === 409 && code === "IDEMPOTENCY_IN_PROGRESS")) {
      return { status: "pending", lastError: message, continueQueue: false };
    }
    if ((status === 400 && ["BAD_REQUEST", "VALIDATION_FAILED", "INVALID_JSON", "INVALID_PARAMETER", "IDEMPOTENCY_KEY_REQUIRED"].includes(code)) ||
        (status === 413 && code === "REQUEST_TOO_LARGE") ||
        (status === 409 && ["CONFLICT", "IDEMPOTENCY_KEY_REUSED"].includes(code))) {
      return { status: "failed", lastError: `Manual verification required: ${message}`, continueQueue: true };
    }
  }
  // A server failure or malformed success response may occur after commit.
  // Do not automatically resend an order with an uncertain outcome.
  return { status: "failed", lastError: "Manual order verification required: order outcome unknown.", continueQueue: false };
}

function validPayload(value: unknown, payablePaise: number): value is OrderPayload {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<OrderPayload>;
  return Array.isArray(p.items) && p.items.length > 0 && p.items.length <= 100 &&
    p.items.every(i => i && typeof i.menuItemId === "string" && i.menuItemId.trim().length > 0 &&
      Number.isInteger(i.quantity) && i.quantity >= 1 && i.quantity <= 999) &&
    Array.isArray(p.payments) && p.payments.length === 1 &&
    p.payments[0]?.method === "CASH" && Number.isFinite(p.payments[0].amount) &&
    p.payments[0].amount === payablePaise / 100;
}

const inTabReplayLocks = new Set<string>();

async function withOfflineQueueLock(
  storeId: string,
  task: () => Promise<void>,
): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    await navigator.locks.request(
      `urqr-order-replay:${storeId}`,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        await task();
      },
    );
    return;
  }

  if (inTabReplayLocks.has(storeId)) {
    return;
  }
  inTabReplayLocks.add(storeId);
  try {
    await task();
  } finally {
    inTabReplayLocks.delete(storeId);
  }
}

export function useOfflineOrderReplay(storeId: string | null, tenantId: string | null, token: string | null) {
  useEffect(() => {
    // Enable replay unless explicitly disabled via VITE_ENABLE_OFFLINE_REPLAY="false".
    if (!storeId || !tenantId || !token || !isLiveOrderMode() ||
        storeId !== getOfflineQueueStoreId(tenantId, token) ||
        import.meta.env.VITE_ENABLE_OFFLINE_REPLAY === "false") return;
    let stopped = false;
    const sameSession = () => !stopped && navigator.onLine &&
      useAuthStore.getState().tenantId === tenantId &&
      useAuthStore.getState().accessToken === token &&
      localStorage.getItem("tenant_id") === tenantId &&
      localStorage.getItem("access_token") === token;
    const notifyQueueUpdated = () => {
      window.dispatchEvent(new Event("urqr:offline-queue-updated"));
    };
    const run = async () => {
      if (!sameSession()) return;
      try {
        await withOfflineQueueLock(storeId, async () => {
          if (!sameSession()) return;
          const orders = await getOfflineOrders(storeId);
          let syncedAny = false;
          for (const order of orders) {
            if (!sameSession()) break;
            if (order.status !== "pending" && order.status !== "syncing") continue;
            // Conservative limit; backend must guarantee at least 24h deduplication.
            if (order.createdAt > Date.now() || Date.now() - order.createdAt >= 23 * 60 * 60 * 1000 ||
                !validPayload(order.payload, order.payablePaise)) {
              await updateOfflineOrderStatus(order.id, storeId, { status: "failed", lastError: "Manual verification required: expired or invalid queued order." });
              notifyQueueUpdated();
              continue;
            }
            await updateOfflineOrderStatus(order.id, storeId, { status: "syncing", retryCount: order.retryCount + 1 });
            notifyQueueUpdated();
            if (!sameSession()) break;
            try {
              const { submitOrder } = await import("../Components/Billing/orderApi");
              const result = await submitOrder(order.payload, { "Idempotency-Key": order.idempotencyKey });
              if (result.demo || !result.orderId) throw new Error("Live order confirmation missing.");
              await updateOfflineOrderStatus(order.id, storeId, { status: "synced", serverOrderId: result.orderId, lastError: undefined });
              syncedAny = true;
              notifyQueueUpdated();
            } catch (error) {
              const failure = classifyOfflineReplayFailure(error);
              await updateOfflineOrderStatus(order.id, storeId, {
                status: failure.status,
                lastError: failure.lastError,
              });
              notifyQueueUpdated();
              if (failure.continueQueue) continue;
              break;
            }
          }
          if (syncedAny) {
            window.dispatchEvent(new Event("urqr:offline-replay-completed"));
          }
        });
      } catch (error) {
        if (import.meta.env.DEV) {
          console.error("[OFFLINE REPLAY] Queue processing failed", error);
        }
      }
    };
    const trigger = () => { void run(); };
    trigger();
    window.addEventListener("online", trigger);
    window.addEventListener("urqr:backend-online", trigger);
    const timer = window.setInterval(trigger, 15000);
    return () => {
      stopped = true;
      window.removeEventListener("online", trigger);
      window.removeEventListener("urqr:backend-online", trigger);
      window.clearInterval(timer);
    };
  }, [storeId, tenantId, token]);
}

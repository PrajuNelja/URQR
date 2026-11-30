import { useEffect } from "react";
import { isAxiosError } from "axios";
import { useAuthStore } from "../../../lib/authStore";
import { getOfflineOrders, updateOfflineOrderStatus } from "../../../lib/indexedDB/offlineOrderStorage";
import { submitOrder, type OrderPayload } from "../Components/Billing/orderApi";
import { isTauriRuntime } from "../../../lib/bridge/bridgeClient";

export function isLiveOrderMode(): boolean {
  return !import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCKS !== "true" || isTauriRuntime();
}

// No HTTP response means the outcome is unknown, not that payment failed.
export function isOrderTransportFailure(error: unknown): boolean {
  return isAxiosError(error) && !error.response &&
    error.config?.method?.toLowerCase() === "post" &&
    error.config?.url === "/orders" &&
    ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(error.code ?? "");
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

export function useOfflineOrderReplay(storeId: string | null, tenantId: string | null, token: string | null) {
  useEffect(() => {
    // Enable only after backend idempotency and retention have been verified.
    if (!storeId || !tenantId || !token || !isLiveOrderMode() ||
        import.meta.env.VITE_ENABLE_OFFLINE_REPLAY !== "true" || !navigator.locks) return;
    let stopped = false;
    const sameSession = () => !stopped && navigator.onLine &&
      useAuthStore.getState().tenantId === tenantId &&
      useAuthStore.getState().accessToken === token &&
      localStorage.getItem("tenant_id") === tenantId &&
      localStorage.getItem("access_token") === token;
    const run = async () => {
      if (!sameSession()) return;
      try {
        await navigator.locks.request(`urqr-order-replay:${storeId}`, { ifAvailable: true }, async lock => {
          if (!lock || !sameSession()) return;
          const orders = await getOfflineOrders(storeId);
          for (const order of orders) {
            if (!sameSession()) break;
            if (order.status !== "pending" && order.status !== "syncing") continue;
            // Conservative limit; backend must guarantee at least 24h deduplication.
            if (Date.now() - order.createdAt >= 23 * 60 * 60 * 1000 ||
                !validPayload(order.payload, order.payablePaise)) {
              await updateOfflineOrderStatus(order.id, storeId, { status: "failed", lastError: "Manual verification required: expired or invalid queued order." });
              continue;
            }
            await updateOfflineOrderStatus(order.id, storeId, { status: "syncing", retryCount: order.retryCount + 1 });
            if (!sameSession()) break;
            try {
              const result = await submitOrder(order.payload, { "Idempotency-Key": order.idempotencyKey });
              if (result.demo || !result.orderId) throw new Error("Live order confirmation missing.");
              await updateOfflineOrderStatus(order.id, storeId, { status: "synced", serverOrderId: result.orderId, lastError: undefined });
            } catch (error) {
              const retryable = isOrderTransportFailure(error);
              await updateOfflineOrderStatus(order.id, storeId, {
                status: retryable ? "pending" : "failed",
                lastError: retryable ? "Order outcome unknown; retry with original key." : "Manual order verification required.",
              });
              break;
            }
          }
        });
      } catch (error) {
        console.error("[OFFLINE REPLAY] Queue processing failed", error);
      }
    };
    const trigger = () => { void run(); };
    trigger();
    window.addEventListener("online", trigger);
    const timer = window.setInterval(trigger, 15000);
    return () => { stopped = true; window.removeEventListener("online", trigger); window.clearInterval(timer); };
  }, [storeId, tenantId, token]);
}

import type { OrderView } from "../../Table_Management/Types/Orders";
import type {
  LiveTableStatusDto,
  WaiterKitchenTicket,
  WaiterMenuItem,
} from "../Types/waiterTablet.types";
import type { fetchCustomerCalls } from "./WaiterTabletApi";

type BackendCustomerCalls = Awaited<ReturnType<typeof fetchCustomerCalls>>;

export interface WaiterOfflineCacheSnapshot {
  liveTables?: LiveTableStatusDto[];
  readyTickets?: WaiterKitchenTicket[];
  customerCalls?: BackendCustomerCalls;
  menuItems?: WaiterMenuItem[];
  kitchenTickets?: WaiterKitchenTicket[];
  tableOrders?: Record<string, OrderView[]>;
  orderDetails?: Record<string, OrderView>;
}

const CACHE_PREFIX = "urqr_waiter_offline_v1_";

function getStorageKey(tenantId?: string | null): string {
  return `${CACHE_PREFIX}${tenantId?.trim() || "default"}`;
}

function canUseStorage(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.localStorage !== "undefined" &&
    import.meta.env.MODE !== "test"
  );
}

export function readWaiterOfflineCache(
  tenantId?: string | null,
): WaiterOfflineCacheSnapshot {
  if (!canUseStorage()) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKey(tenantId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as WaiterOfflineCacheSnapshot | null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeWaiterOfflineCache(
  tenantId: string | null | undefined,
  patch: Partial<WaiterOfflineCacheSnapshot>,
): void {
  if (!canUseStorage()) return;
  try {
    const prev = readWaiterOfflineCache(tenantId);
    const next: WaiterOfflineCacheSnapshot = {
      ...prev,
      ...patch,
      tableOrders:
        patch.tableOrders || prev.tableOrders
          ? { ...(prev.tableOrders ?? {}), ...(patch.tableOrders ?? {}) }
          : undefined,
      orderDetails:
        patch.orderDetails || prev.orderDetails
          ? { ...(prev.orderDetails ?? {}), ...(patch.orderDetails ?? {}) }
          : undefined,
    };
    window.localStorage.setItem(getStorageKey(tenantId), JSON.stringify(next));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

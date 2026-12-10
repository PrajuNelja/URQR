// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOfflineQueueStoreId, useOfflineOrderReplay } from "./useOfflineOrderReplay";

const mocks = vi.hoisted(() => ({
  getOfflineOrders: vi.fn(), updateOfflineOrderStatus: vi.fn(), submitOrder: vi.fn(),
  auth: {tenantId:"hotel-1",accessToken:"test-token"},
}));
vi.mock("../../../lib/authStore", () => ({ useAuthStore: {getState: () => mocks.auth} }));
vi.mock("../../../lib/jwt", () => ({ decodeJWT: (token: string) => ({hotel_id:"hotel-1", uid: token === "test-token" ? "cashier-1" : "cashier-2"}) }));
vi.mock("../../../lib/indexedDB/offlineOrderStorage", () => ({getOfflineOrders:mocks.getOfflineOrders,updateOfflineOrderStatus:mocks.updateOfflineOrderStatus}));
vi.mock("../Components/Billing/orderApi", () => ({submitOrder:mocks.submitOrder}));
vi.mock("../../../lib/bridge/bridgeClient", () => ({isTauriRuntime: () => false}));

const storeId = "live:orders-v3:hotel-1:cashier-1";
let originalLocks: PropertyDescriptor | undefined;
function order(n: number) {
  return {id:`order-${n}`,storeId,idempotencyKey:`key-${n}`,status:"pending",retryCount:0,createdAt:Date.now()-1000,queueSequence:n,payablePaise:10000,payload:{items:[{menuItemId:`menu-${n}`,quantity:1}],payments:[{method:"CASH",amount:100}]}};
}
function httpError(status: number, code: string) {return {isAxiosError:true,response:{status,data:{code,message:code}}};}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("VITE_ENABLE_MOCKS", "false");
  vi.stubEnv("VITE_ENABLE_OFFLINE_REPLAY", "true");
  vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
  localStorage.setItem("tenant_id",mocks.auth.tenantId);
  localStorage.setItem("access_token",mocks.auth.accessToken);
  originalLocks = Object.getOwnPropertyDescriptor(navigator,"locks");
  Object.defineProperty(navigator,"locks",{configurable:true,value:{request: async (_name: string,_options: unknown,callback: (lock: object) => Promise<void>) => callback({})}});
  mocks.updateOfflineOrderStatus.mockResolvedValue(undefined);
  mocks.getOfflineOrders.mockResolvedValue(Array.from({length:11},(_,i)=>order(i+1)));
  mocks.submitOrder.mockImplementation(async (_payload: unknown,headers: Record<string,string>) => ({demo:false,orderId:`server-${headers["Idempotency-Key"]}`}));
});
afterEach(() => {
  cleanup();
  if(originalLocks) Object.defineProperty(navigator,"locks",originalLocks);
  else Reflect.deleteProperty(navigator,"locks");
  localStorage.removeItem("tenant_id");
  localStorage.removeItem("access_token");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function start() {return renderHook(() => useOfflineOrderReplay(storeId,mocks.auth.tenantId,mocks.auth.accessToken));}

describe("Offline order replay", () => {
  it("drains 11 queued Cash orders in FIFO order despite a permanent 400 failure", async () => {
    mocks.submitOrder.mockImplementation(async (_payload: unknown,headers: Record<string,string>) => {
      if(headers["Idempotency-Key"] === "key-4") throw httpError(400,"VALIDATION_FAILED");
      return {demo:false,orderId:`server-${headers["Idempotency-Key"]}`};
    });
    start();
    await waitFor(() => expect(mocks.updateOfflineOrderStatus).toHaveBeenCalledWith("order-11",storeId,expect.objectContaining({status:"synced"})));
    expect(mocks.submitOrder.mock.calls.map(call=>call[1]["Idempotency-Key"])).toEqual(Array.from({length:11},(_,i)=>`key-${i+1}`));
    expect(mocks.updateOfflineOrderStatus).toHaveBeenCalledWith("order-4",storeId,expect.objectContaining({status:"failed"}));
    expect(mocks.updateOfflineOrderStatus.mock.calls.filter(call=>call[2].status === "synced")).toHaveLength(10);
  });
  it("stops on a retryable failure and preserves the original order for retry", async () => {
    mocks.submitOrder.mockRejectedValueOnce(httpError(409,"IDEMPOTENCY_IN_PROGRESS"));
    start();
    await waitFor(() => expect(mocks.updateOfflineOrderStatus).toHaveBeenCalledWith("order-1",storeId,expect.objectContaining({status:"pending"})));
    expect(mocks.submitOrder).toHaveBeenCalledTimes(1);
    expect(mocks.submitOrder.mock.calls[0][1]).toEqual({"Idempotency-Key":"key-1"});
  });
  it("does not replay with the safety flag disabled", async () => {
    vi.stubEnv("VITE_ENABLE_OFFLINE_REPLAY","false");
    start();
    expect(mocks.getOfflineOrders).not.toHaveBeenCalled();
    expect(mocks.submitOrder).not.toHaveBeenCalled();
  });
  it("uses different queue IDs for different cashiers and rejects tenant mismatch", () => {
    expect(getOfflineQueueStoreId("hotel-1","test-token")).toBe(storeId);
    expect(getOfflineQueueStoreId("hotel-1","other-token")).toBe("live:orders-v3:hotel-1:cashier-2");
    expect(getOfflineQueueStoreId("other-hotel","test-token")).toBeNull();
  });
  it("falls back to an in-tab queue lock when navigator.locks is unavailable (HTTP LAN/domain)", async () => {
    Reflect.deleteProperty(navigator, "locks");
    mocks.getOfflineOrders.mockResolvedValue([order(1), order(2)]);
    start();
    await waitFor(() => expect(mocks.updateOfflineOrderStatus).toHaveBeenCalledWith("order-2", storeId, expect.objectContaining({ status: "synced" })));
    expect(mocks.submitOrder.mock.calls.map(call => call[1]["Idempotency-Key"])).toEqual(["key-1", "key-2"]);
  });
});

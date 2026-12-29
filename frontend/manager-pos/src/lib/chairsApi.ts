import axios from "axios";
import { ZodError } from "zod";

import { apiClient } from "./apiClient";
import {
  AssignmentRequestSchema,
  BulkCreateRequestSchema,
  ChairResponseListSchema,
  ChairResponseSchema,
  ChairStatusRequestSchema,
  LiveChairStatusListSchema,
  LiveChairStatusSchema,
  RangeAssignmentRequestSchema,
  type BulkCreateRequest,
  type ChairResponse,
  type ChairStaffWaiter,
  type LiveChairStatusDto,
  type RangeAssignmentRequest,
} from "../pages/Table_Management/Types/chairs";

export const CHAIR_LIST_KEY = ["pos", "chairs"] as const;
export const LIVE_CHAIRS_KEY = ["pos", "chairs", "live"] as const;
export const CHAIR_WAITERS_KEY = ["pos", "chairs", "waiters"] as const;
export const HOTEL_CHAIR_CODE_KEY = ["pos", "hotel", "chair-code"] as const;

export function extractChairApiErrorMessage(
  err: unknown,
  fallback: string,
): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { message?: string; error?: string; detail?: string }
      | undefined;
    if (typeof data?.message === "string" && data.message.trim()) {
      return data.message;
    }
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (typeof data?.error === "string" && data.error.trim()) {
      return data.error;
    }
    if (err.response?.status === 403) {
      return "Only managers can manage dining chairs.";
    }
  }
  if (err instanceof ZodError) {
    const messages = Array.from(
      new Set(
        err.issues
          .map((issue) => issue.message.trim())
          .filter(Boolean),
      ),
    );
    if (messages.length > 0) {
      return messages.join(" • ");
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

/**
 * Get the hotel's three-letter chair code (`GET /api/v1/hotel/chair-code`).
 */
export async function getHotelChairCode(
  signal?: AbortSignal,
): Promise<string | null> {
  const response = await apiClient.get<{ chairCode?: string | null }>(
    "/hotel/chair-code",
    { signal },
  );
  const code = response.data?.chairCode;
  return typeof code === "string" && code.trim() ? code.trim().toUpperCase() : null;
}

/**
 * Set the hotel's three-letter chair code once (`POST /api/v1/hotel/chair-code`).
 */
export async function setHotelChairCode(
  chairCode: string,
  signal?: AbortSignal,
): Promise<string> {
  const normalized = chairCode.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new Error("Hotel chair code must be exactly 3 letters (A-Z).");
  }
  const response = await apiClient.post<{ chairCode: string }>(
    "/hotel/chair-code",
    { chairCode: normalized },
    { signal },
  );
  return response.data.chairCode;
}

/**
 * List all hotel chairs without exposing QR secrets (`GET /api/v1/chairs`).
 */
export async function getChairs(signal?: AbortSignal): Promise<ChairResponse[]> {
  const response = await apiClient.get<unknown>("/chairs", { signal });
  return ChairResponseListSchema.parse(response.data);
}

function isLiveChairsEndpointFallbackError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === 404) return true;
  if (status === 500) {
    const code = (error.response?.data as { code?: unknown } | undefined)?.code;
    return code === "INTERNAL_ERROR" || code === undefined;
  }
  return false;
}

/**
 * List active chairs with their latest live order status (`GET /api/v1/chairs/live`).
 * Falls back cleanly to combining `GET /chairs` + `GET /orders` if `/chairs/live` fails
 * with 404/500 against an older backend binary.
 */
export async function getLiveChairs(
  signal?: AbortSignal,
): Promise<LiveChairStatusDto[]> {
  try {
    const response = await apiClient.get<unknown>("/chairs/live", { signal });
    return LiveChairStatusListSchema.parse(response.data);
  } catch (error) {
    if (!isLiveChairsEndpointFallbackError(error)) {
      throw error;
    }
    const chairs = await getChairs(signal);
    const ordersRes = await apiClient
      .get<{ content?: Array<{
        id: string;
        orderNumber: string;
        status: string;
        paymentStatus: string;
        kitchenStatus?: string | null;
        orderSource?: string | null;
        chairCode?: string | null;
        tableCode?: string | null;
        grandTotal: number;
        paidAmount?: number;
        balanceDue?: number | null;
        updatedAt?: string;
        items?: Array<{ quantity: number; kitchenStatus?: string | null }>;
      }> }>("/orders", {
        params: { status: "OPEN", page: 0, size: 100 },
        signal,
      })
      .catch(() => null);

    const openOrders = ordersRes?.data?.content ?? [];
    const byChair = new Map<string, typeof openOrders>();
    for (const order of openOrders) {
      if (order.status === "CANCELLED" || order.paymentStatus === "PAID") continue;
      const code = (order.chairCode ?? order.tableCode)?.trim();
      if (!code) continue;
      const list = byChair.get(code) ?? [];
      list.push(order);
      byChair.set(code, list);
    }

    return chairs
      .filter((chair) => chair.active)
      .map((chair) => {
        const activeOrders = byChair.get(chair.chairCode) ?? [];
        const latestOrder = activeOrders[0] ?? null;
        const grandTotal = activeOrders.length
          ? Number(activeOrders.reduce((s, o) => s + o.grandTotal, 0).toFixed(2))
          : null;
        const balanceDue = activeOrders.length
          ? Number(
              activeOrders
                .reduce(
                  (s, o) =>
                    s +
                    (o.balanceDue ??
                      Math.max(0, Number((o.grandTotal - (o.paidAmount ?? 0)).toFixed(2)))),
                  0,
                )
                .toFixed(2),
            )
          : null;
        const hasReady = activeOrders.some((o) => o.kitchenStatus === "READY");
        const hasCooking = activeOrders.some(
          (o) => o.kitchenStatus === "QUEUED" || o.kitchenStatus === "PREPARING",
        );
        const floorState: LiveChairStatusDto["floorState"] =
          activeOrders.length === 0
            ? "FREE"
            : hasReady
              ? "READY"
              : hasCooking
                ? "COOKING"
                : (balanceDue ?? 0) > 0
                  ? "BILL_DUE"
                  : "VACATE_PENDING";
        const itemCount = activeOrders.reduce(
          (sum, o) =>
            sum +
            (o.items ?? []).reduce(
              (lineSum, item) =>
                item.kitchenStatus === "CANCELLED" ? lineSum : lineSum + item.quantity,
              0,
            ),
          0,
        );
        const rawKitchenStatus = hasReady
          ? "READY"
          : activeOrders.some((o) => o.kitchenStatus === "PREPARING")
            ? "PREPARING"
            : activeOrders.some((o) => o.kitchenStatus === "QUEUED")
              ? "QUEUED"
              : latestOrder?.kitchenStatus?.trim().toUpperCase() ?? null;
        const kitchenStatus: LiveChairStatusDto["kitchenStatus"] =
          rawKitchenStatus === "COOKING"
            ? "PREPARING"
            : rawKitchenStatus === "QUEUED" ||
                rawKitchenStatus === "PREPARING" ||
                rawKitchenStatus === "READY" ||
                rawKitchenStatus === "SERVED" ||
                rawKitchenStatus === "CANCELLED"
              ? rawKitchenStatus
              : null;
        const paymentStatus =
          activeOrders.length === 0
            ? null
            : activeOrders.some(
                  (o) => o.paymentStatus === "PARTIAL" || (o.paidAmount ?? 0) > 0,
                )
              ? "PARTIAL"
              : "UNPAID";

        return LiveChairStatusSchema.parse({
          chairId: chair.id,
          chairCode: chair.chairCode,
          active: chair.active,
          floorState,
          activeOrderId: latestOrder?.id ?? null,
          orderNumber: latestOrder?.orderNumber ?? null,
          orderSource: latestOrder?.orderSource ?? null,
          kitchenStatus,
          paymentStatus,
          itemCount,
          grandTotal,
          balanceDue,
          updatedAt: latestOrder?.updatedAt ?? chair.updatedAt,
        });
      });
  }
}

/**
 * Bulk create standalone QR chairs (`POST /api/v1/chairs/bulk`).
 */
export async function createChairsBulk(
  payload: BulkCreateRequest,
  signal?: AbortSignal,
): Promise<ChairResponse[]> {
  const validPayload = BulkCreateRequestSchema.parse(payload);
  const response = await apiClient.post<unknown>("/chairs/bulk", validPayload, {
    signal,
  });
  return ChairResponseListSchema.parse(response.data);
}

/**
 * Assign or unassign a continuous chair-code range (`POST /api/v1/chairs/assignments`).
 */
export async function assignChairRange(
  payload: RangeAssignmentRequest,
  signal?: AbortSignal,
): Promise<ChairResponse[]> {
  const validPayload = RangeAssignmentRequestSchema.parse(payload);
  const response = await apiClient.post<unknown>(
    "/chairs/assignments",
    validPayload,
    { signal },
  );
  return ChairResponseListSchema.parse(response.data);
}

/**
 * Assign one chair to a waiter or clear its assignment (`PUT /api/v1/chairs/{chairCode}/assignment`).
 */
export async function assignChair(
  chairCode: string,
  waiterId: string | null,
  signal?: AbortSignal,
): Promise<ChairResponse> {
  const validPayload = AssignmentRequestSchema.parse({ waiterId });
  const response = await apiClient.put<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/assignment`,
    validPayload,
    { signal },
  );
  return ChairResponseSchema.parse(response.data);
}

/**
 * View a chair's existing QR URL without rotating it (`GET /api/v1/chairs/{chairCode}/qr`).
 */
export async function getChairQr(
  chairCode: string,
  signal?: AbortSignal,
): Promise<ChairResponse> {
  const response = await apiClient.get<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/qr`,
    { signal },
  );
  return ChairResponseSchema.parse(response.data);
}

/**
 * Regenerate a chair's QR secret and URL (`POST /api/v1/chairs/{chairCode}/rotate-qr`).
 */
export async function rotateChairQr(
  chairCode: string,
  signal?: AbortSignal,
): Promise<ChairResponse> {
  const response = await apiClient.post<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/rotate-qr`,
    {},
    { signal },
  );
  return ChairResponseSchema.parse(response.data);
}

/**
 * Activate or deactivate a chair (`PATCH /api/v1/chairs/{chairCode}/status`).
 */
export async function setChairStatus(
  chairCode: string,
  active: boolean,
  signal?: AbortSignal,
): Promise<ChairResponse> {
  const validPayload = ChairStatusRequestSchema.parse({ active });
  const response = await apiClient.patch<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/status`,
    validPayload,
    { signal },
  );
  return ChairResponseSchema.parse(response.data);
}

/**
 * Vacate a paid and served chair (`POST /api/v1/chairs/{chairCode}/vacate`).
 */
export async function vacateChair(
  chairCode: string,
  signal?: AbortSignal,
): Promise<LiveChairStatusDto> {
  const response = await apiClient.post<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/vacate`,
    {},
    { signal },
  );
  return LiveChairStatusSchema.parse(response.data);
}

/**
 * Clear the active customer device lock on a chair (`POST /api/v1/chairs/{chairCode}/reset-lock`).
 */
export async function resetChairDeviceLock(
  chairCode: string,
  signal?: AbortSignal,
): Promise<ChairResponse> {
  const response = await apiClient.post<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/reset-lock`,
    {},
    { signal },
  );
  return ChairResponseSchema.parse(response.data);
}

/**
 * List active chairs assigned to the signed-in waiter (`GET /api/v1/chairs/assigned`).
 */
export async function getAssignedChairs(
  signal?: AbortSignal,
): Promise<ChairResponse[]> {
  const response = await apiClient.get<unknown>("/chairs/assigned", { signal });
  return ChairResponseListSchema.parse(response.data);
}

/**
 * List active waiters for chair assignment dropdowns (`GET /api/v1/users`).
 */
export async function getChairWaiters(
  signal?: AbortSignal,
): Promise<ChairStaffWaiter[]> {
  const response = await apiClient.get<unknown>("/users", { signal });
  const rows = Array.isArray(response.data) ? response.data : [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id : "";
    const username = typeof r.username === "string" ? r.username : "";
    const roleName =
      typeof r.roleName === "string"
        ? r.roleName
        : typeof r.role === "string"
          ? r.role
          : "";
    const active = typeof r.active === "boolean" ? r.active : true;
    if (!id || !username || roleName.toUpperCase() !== "WAITER" || !active) {
      return [];
    }
    return [{ id, username, roleName, active }];
  });
}

export interface ChairSplitShareView {
  intentId: string;
  shareIndex: number;
  totalShares: number;
  splitMode: string;
  method: string;
  amountPaise: number;
  loyaltyAppliedPaise: number;
  status: string;
  refundStatus?: string | null;
  expiresAt?: string | null;
}

export interface ChairSplitSessionView {
  splitSessionId?: string | null;
  chairCode: string;
  splitEnabled: boolean;
  splitMode: string;
  modeLocked: boolean;
  totalShares: number;
  paidSharesCount: number;
  grandTotalPaise: number;
  paidPaise: number;
  writeOffPaise: number;
  remainingDuePaise: number;
  availableToReservePaise: number;
  pendingOnlinePaise: number;
  pendingCashPaise: number;
  overpaidCreditPaise: number;
  heldItemCount?: number;
  shares: ChairSplitShareView[];
}

export const CHAIR_SPLIT_SESSION_KEY = ["pos", "chair-split-session"] as const;

export async function getChairSplitSession(
  chairCode: string,
  signal?: AbortSignal,
  orderId?: string | null,
): Promise<ChairSplitSessionView> {
  const response = await apiClient.get<ChairSplitSessionView>(
    `/chairs/${encodeURIComponent(chairCode)}/split-session`,
    {
      signal,
      ...(orderId?.trim() ? { params: { orderId: orderId.trim() } } : {}),
    },
  );
  return response.data;
}

export interface ChairRemainingSettlementResult {
  chairCode: string;
  settledOrders: number;
  settledAmount: number;
  writeOff: boolean;
  method: string;
}

/**
 * Settle or write off any remaining unpaid chair split balance (`POST /api/v1/chairs/{chairCode}/split-session/settle-remaining`).
 */
export async function settleChairRemainingBalance(
  chairCode: string,
  payload: {
    method?: "CASH" | "CARD";
    reference?: string;
    writeOff?: boolean;
    reason?: string;
  },
  signal?: AbortSignal,
): Promise<ChairRemainingSettlementResult> {
  const response = await apiClient.post<ChairRemainingSettlementResult>(
    `/chairs/${encodeURIComponent(chairCode)}/split-session/settle-remaining`,
    payload,
    { signal },
  );
  return response.data;
}

/**
 * Confirm Cash received for an individual customer split share (`POST /api/v1/orders/group-payment-intents/{intentId}/cash-confirmation`).
 */
export async function confirmSplitCashShare(
  intentId: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await apiClient.post(
    `/orders/group-payment-intents/${encodeURIComponent(intentId)}/cash-confirmation`,
    undefined,
    { signal },
  );
  return response.data;
}

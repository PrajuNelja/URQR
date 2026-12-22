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

/**
 * List active chairs with their latest live order status (`GET /api/v1/chairs/live`).
 */
export async function getLiveChairs(
  signal?: AbortSignal,
): Promise<LiveChairStatusDto[]> {
  const response = await apiClient.get<unknown>("/chairs/live", { signal });
  return LiveChairStatusListSchema.parse(response.data);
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

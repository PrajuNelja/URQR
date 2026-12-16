import axios from "axios";

import { apiClient } from "./apiClient";
import {
  CreateStaffUserSchema,
  StaffRoleDtoSchema,
  StaffRoleListSchema,
  StaffStatusRequestSchema,
  StaffUserDtoSchema,
  StaffUserListSchema,
  UpdateStaffUserSchema,
  type CreateStaffUserRequest,
  type StaffRoleDto,
  type StaffUserDto,
  type UpdateStaffUserRequest,
} from "../pages/Table_Management/Types/staff";

export const STAFF_LIST_KEY = ["pos", "staff"] as const;
export const STAFF_ROLES_KEY = ["pos", "staff", "roles"] as const;

export function extractStaffApiErrorMessage(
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
      return "Only managers can manage staff accounts.";
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

/**
 * List all staff accounts in the authenticated hotel (`GET /api/v1/users`).
 */
export async function getStaff(signal?: AbortSignal): Promise<StaffUserDto[]> {
  const response = await apiClient.get<unknown>("/users", { signal });
  return StaffUserListSchema.parse(response.data);
}

/**
 * Fetch a single staff account (`GET /api/v1/users/{id}`).
 */
export async function getStaffMember(
  id: string,
  signal?: AbortSignal,
): Promise<StaffUserDto> {
  const response = await apiClient.get<unknown>(
    `/users/${encodeURIComponent(id)}`,
    { signal },
  );
  return StaffUserDtoSchema.parse(response.data);
}

/**
 * Create a staff account (`POST /api/v1/users`).
 */
export async function createStaffMember(
  payload: CreateStaffUserRequest,
  signal?: AbortSignal,
): Promise<StaffUserDto> {
  const valid = CreateStaffUserSchema.parse(payload);
  const response = await apiClient.post<unknown>("/users", valid, { signal });
  return StaffUserDtoSchema.parse(response.data);
}

/**
 * Update a staff account's role, password, or kitchen station (`PATCH /api/v1/users/{id}`).
 */
export async function updateStaffMember(
  id: string,
  payload: UpdateStaffUserRequest,
  signal?: AbortSignal,
): Promise<StaffUserDto> {
  const parsed = UpdateStaffUserSchema.parse(payload);
  const body: Record<string, unknown> = {};
  if (parsed.roleId !== undefined) body.roleId = parsed.roleId;
  if (parsed.kitchenStation !== undefined) {
    body.kitchenStation = parsed.kitchenStation;
  }
  if (parsed.password && parsed.password.length > 0) {
    body.password = parsed.password;
  }
  const response = await apiClient.patch<unknown>(
    `/users/${encodeURIComponent(id)}`,
    body,
    { signal },
  );
  return StaffUserDtoSchema.parse(response.data);
}

/**
 * Activate or suspend a staff account (`PATCH /api/v1/users/{id}/status`).
 */
export async function setStaffStatus(
  id: string,
  active: boolean,
  signal?: AbortSignal,
): Promise<StaffUserDto> {
  const valid = StaffStatusRequestSchema.parse({ active });
  const response = await apiClient.patch<unknown>(
    `/users/${encodeURIComponent(id)}/status`,
    valid,
    { signal },
  );
  return StaffUserDtoSchema.parse(response.data);
}

/**
 * List available staff roles in the authenticated hotel (`GET /api/v1/roles`).
 */
export async function getStaffRoles(
  signal?: AbortSignal,
): Promise<StaffRoleDto[]> {
  const response = await apiClient.get<unknown>("/roles", { signal });
  return StaffRoleListSchema.parse(response.data);
}

/**
 * Create a hotel staff role (`POST /api/v1/roles`) when a standard role is missing.
 */
export async function createStaffRole(
  name: "CASHIER" | "COOK" | "WAITER",
  signal?: AbortSignal,
): Promise<StaffRoleDto> {
  const response = await apiClient.post<unknown>("/roles", { name }, { signal });
  return StaffRoleDtoSchema.parse(response.data);
}

import { z } from "zod";
import { apiClient } from "./apiClient";

export const DiningTableSchema = z.object({
  id: z.string().min(1),
  tableCode: z.string().min(1),
  label: z.string().min(1),
  qrToken: z.string().nullable().optional(),
  qrUrl: z.string().min(1).optional(),
  active: z.boolean(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export type DiningTable = z.infer<typeof DiningTableSchema>;

export interface LiveDiningTable {
  id: string;
  tableCode: string;
  label: string;
  status?: string;
  orderNumber?: string;
  orderStatus?: string;
  kitchenStatus?: string;
}

export const DiningTableListSchema = z.array(DiningTableSchema);

export const CreateDiningTableRequestSchema = z.object({
  tableCode: z
    .string()
    .trim()
    .min(1, "Table code is required")
    .max(32, "Table code must be at most 32 characters"),
  label: z
    .string()
    .trim()
    .min(1, "Table label is required")
    .max(64, "Table label must be at most 64 characters"),
});

export type CreateDiningTableRequest = z.infer<
  typeof CreateDiningTableRequestSchema
>;

export const UpdateTableStatusRequestSchema = z.object({
  active: z.boolean(),
});

export type UpdateTableStatusRequest = z.infer<
  typeof UpdateTableStatusRequestSchema
>;

/**
 * Fetches all dining tables for the authenticated hotel (`GET /api/v1/tables`).
 */
export async function getTables(signal?: AbortSignal): Promise<DiningTable[]> {
  const response = await apiClient.get<unknown>("/tables", { signal });
  return DiningTableListSchema.parse(response.data);
}

function optionalRecordString(
  record: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

export function parseLiveDiningTables(data: unknown): LiveDiningTable[] {
  const root =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(root?.tables)
      ? root.tables
      : Array.isArray(root?.content)
        ? root.content
        : null;
  if (!rows) throw new Error("Invalid live tables response");

  return rows.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    const tableCode = optionalRecordString(record, "tableCode", "code", "tableNumber");
    const id = optionalRecordString(record, "tableId", "id") ?? tableCode;
    if (!id || !tableCode) return [];

    return [
      {
        id,
        tableCode,
        label:
          optionalRecordString(record, "label", "tableLabel", "name") ?? tableCode,
        status: optionalRecordString(
          record,
          "tableStatus",
          "occupancyStatus",
          "status",
        ),
        orderNumber: optionalRecordString(
          record,
          "orderNumber",
          "activeOrderNumber",
        ),
        orderStatus: optionalRecordString(record, "orderStatus"),
        kitchenStatus: optionalRecordString(record, "kitchenStatus"),
      },
    ];
  });
}

/** Fetches the tenant-scoped live floor snapshot expected by the waiter tracker. */
export async function getLiveTables(signal?: AbortSignal): Promise<LiveDiningTable[]> {
  const response = await apiClient.get<unknown>("/tables/live", { signal });
  return parseLiveDiningTables(response.data);
}

/**
 * Creates a new dining table with an auto-generated QR token (`POST /api/v1/tables`).
 */
export async function createTable(
  payload: CreateDiningTableRequest,
): Promise<DiningTable> {
  const validated = CreateDiningTableRequestSchema.parse(payload);
  const response = await apiClient.post<unknown>("/tables", validated);
  return DiningTableSchema.parse(response.data);
}

/**
 * Enables or disables a dining table QR (`PATCH /api/v1/tables/{id}/status`).
 */
export async function toggleTableStatus(
  tableId: string,
  active: boolean,
): Promise<DiningTable> {
  const cleanId = tableId.trim();
  if (!cleanId) {
    throw new Error("Table ID is required.");
  }
  const body = UpdateTableStatusRequestSchema.parse({ active });
  const response = await apiClient.patch<unknown>(
    `/tables/${encodeURIComponent(cleanId)}/status`,
    body,
  );
  return DiningTableSchema.parse(response.data);
}

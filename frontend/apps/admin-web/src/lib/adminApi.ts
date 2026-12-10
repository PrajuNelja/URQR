import axios from "axios";
import { z } from "zod";
import {
  AuditRecordSchema,
  AuthResponseSchema,
  KitchenStationSchema,
  LoginRequestSchema,
  OrderFeedbackSchema,
  PlatformHotelSchema,
  type AuditRecord,
  type AuthResponse,
  type KitchenStation,
  type LoginRequest,
  type OrderFeedback,
  type PlatformHotel,
} from "@urqr/types";
import { apiClient } from "./apiClient";
import type { QrBatchSticker } from "./qrSvg";

export function formatAdminApiError(
  error: unknown,
  fallback = "Request failed.",
): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 403) {
      return "Manager role is required for this property-scoped action. Sign in as Property Manager or select an authorized tenant.";
    }
    const msg = (error.response?.data as { message?: string } | undefined)
      ?.message;
    if (typeof msg === "string" && msg.trim()) {
      return msg;
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export const PlatformHotelSummarySchema = z.object({
  hotelId: z.string().min(1),
  name: z.string().min(1),
  currencyCode: z.string().length(3),
  timezone: z.string().min(1),
  status: z.string().min(1),
  createdAt: z.string().min(1),
  activeTableCount: z.number().int().nonnegative(),
  todayOrderCount: z.number().int().nonnegative(),
});
export type PlatformHotelSummary = z.infer<typeof PlatformHotelSummarySchema>;

export const PagePlatformHotelSummarySchema = z.object({
  content: z.array(PlatformHotelSummarySchema),
  totalPages: z.number().int().nonnegative().optional().default(1),
  totalElements: z.number().int().nonnegative().optional().default(0),
  number: z.number().int().nonnegative().optional().default(0),
  size: z.number().int().positive().optional().default(20),
});
export type PagePlatformHotelSummary = z.infer<
  typeof PagePlatformHotelSummarySchema
>;

export const CreateWizardHotelRequestSchema = z.object({
  name: z.string().trim().min(1, "Hotel name is required").max(160),
  code: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/,
      "Code must be 3-64 alphanumeric, hyphen, or underscore characters",
    ),
  timezone: z.string().trim().min(1, "Timezone is required"),
  currency: z.string().trim().length(3, "Currency must be a 3-letter ISO code"),
  managerUsername: z
    .string()
    .trim()
    .email("Valid manager email is required")
    .max(254),
  managerPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72),
});
export type CreateWizardHotelRequest = z.infer<
  typeof CreateWizardHotelRequestSchema
>;

export const CreateWizardHotelResponseSchema = z.object({
  hotelId: z.string().min(1),
  managerUserId: z.string().min(1),
  roleIds: z.record(z.string(), z.string()).optional(),
});
export type CreateWizardHotelResponse = z.infer<
  typeof CreateWizardHotelResponseSchema
>;

export const BackendHotelSettingsSchema = z.object({
  hotelId: z.string().min(1),
  cgstRate: z.number().min(0).max(28),
  sgstRate: z.number().min(0).max(28),
  vatRate: z.number().min(0).max(28),
  receiptHeader: z.string().nullable().optional(),
  receiptFooter: z.string().nullable().optional(),
  selfCheckoutEnabled: z.boolean(),
  payAtCounterEnabled: z.boolean(),
});
export type BackendHotelSettings = z.infer<typeof BackendHotelSettingsSchema>;

export const RoleItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});
export type RoleItem = z.infer<typeof RoleItemSchema>;

export const StaffUserItemSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  status: z.string().min(1),
  roleId: z.string().min(1),
  role: z.string().min(1),
  kitchenStation: KitchenStationSchema.nullable().optional(),
  createdAt: z.string().min(1),
});
export type StaffUserItem = z.infer<typeof StaffUserItemSchema>;

export const AdminMenuCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  active: z.boolean().optional().default(true),
});
export type AdminMenuCategory = z.infer<typeof AdminMenuCategorySchema>;

export const AdminMenuItemSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1),
  categoryName: z.string().optional(),
  name: z.string().min(1),
  price: z.number().nonnegative(),
  available: z.boolean(),
  discountPercent: z.number().min(0).max(100).optional().default(0),
  cgstRate: z.number().min(0).max(100).optional().default(0),
  sgstRate: z.number().min(0).max(100).optional().default(0),
  vatRate: z.number().min(0).max(100).optional().default(0),
  kitchenStation: KitchenStationSchema.nullable().optional(),
});
export type AdminMenuItem = z.infer<typeof AdminMenuItemSchema>;

export const AdminDiningTableSchema = z.object({
  id: z.string().min(1),
  hotelCode: z.string().optional(),
  tableCode: z.string().min(1),
  label: z.string().min(1),
  active: z.boolean(),
  qrUrl: z.string().optional(),
  qrToken: z.string().nullable().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type AdminDiningTable = z.infer<typeof AdminDiningTableSchema>;

export const BackendQrBatchItemSchema = z.object({
  tableCode: z.string().min(1),
  label: z.string().min(1),
  qrToken: z.string().nullable().optional(),
  customerPath: z.string().min(1),
});
export type BackendQrBatchItem = z.infer<typeof BackendQrBatchItemSchema>;

export const BackendDeviceStatusSchema = z.object({
  id: z.string().min(1),
  hotelId: z.string().min(1),
  deviceType: z.string().min(1),
  label: z.string().min(1),
  bridgeOnline: z.boolean(),
  appVersion: z.string().nullable().optional(),
  lastSeenAt: z.string().nullable().optional(),
});
export type BackendDeviceStatus = z.infer<typeof BackendDeviceStatusSchema>;

export const DailySalesReportSchema = z.object({
  businessDate: z.string().min(1),
  currency: z.string().min(1),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  totalPayments: z.number().nonnegative(),
  ordersWithPayments: z.number().int().nonnegative(),
});
export type DailySalesReport = z.infer<typeof DailySalesReportSchema>;

export const AdminOrderSummarySchema = z.object({
  id: z.string().min(1),
  orderNumber: z.string().min(1),
  status: z.string().min(1),
  paymentStatus: z.string().optional(),
  kitchenStatus: z.string().nullable().optional(),
  tableCode: z.string().nullable().optional(),
  subtotal: z.number().nonnegative().optional().default(0),
  taxTotal: z.number().nonnegative().optional().default(0),
  grandTotal: z.number().nonnegative().optional().default(0),
  createdAt: z.string().min(1),
});
export type AdminOrderSummary = z.infer<typeof AdminOrderSummarySchema>;

export const PageAuditSchema = z.object({
  content: z.array(AuditRecordSchema),
  totalPages: z.number().int().nonnegative().optional().default(1),
  totalElements: z.number().int().nonnegative().optional().default(0),
  number: z.number().int().nonnegative().optional().default(0),
});
export type PageAudit = z.infer<typeof PageAuditSchema>;

export async function loginPlatformAdmin(
  payload: LoginRequest,
): Promise<AuthResponse> {
  const valid = LoginRequestSchema.parse(payload);
  const res = await apiClient.post<unknown>("/platform/auth/login", valid);
  return AuthResponseSchema.parse(res.data);
}

export async function loginPropertyManager(
  payload: LoginRequest,
): Promise<AuthResponse> {
  const valid = LoginRequestSchema.parse(payload);
  const res = await apiClient.post<unknown>("/auth/login", valid);
  return AuthResponseSchema.parse(res.data);
}

export async function listPlatformHotels(params: {
  search?: string;
  status?: string;
  page?: number;
  size?: number;
}): Promise<PagePlatformHotelSummary> {
  const res = await apiClient.get<unknown>("/platform/hotels", {
    params: {
      ...(params.search?.trim() ? { search: params.search.trim() } : {}),
      ...(params.status && params.status !== "ALL"
        ? { status: params.status }
        : {}),
      page: params.page ?? 0,
      size: params.size ?? 20,
    },
  });
  return PagePlatformHotelSummarySchema.parse(res.data);
}

export async function createPlatformHotel(
  payload: CreateWizardHotelRequest,
): Promise<CreateWizardHotelResponse> {
  const valid = CreateWizardHotelRequestSchema.parse(payload);
  const res = await apiClient.post<unknown>("/platform/hotels", {
    ...valid,
    code: valid.code.trim().toUpperCase(),
    currency: valid.currency.trim().toUpperCase(),
  });
  return CreateWizardHotelResponseSchema.parse(res.data);
}

export async function togglePlatformHotelStatus(
  hotelId: string,
  active: boolean,
): Promise<PlatformHotel> {
  const res = await apiClient.patch<unknown>(
    `/platform/hotels/${encodeURIComponent(hotelId)}/status`,
    { active },
  );
  return PlatformHotelSchema.parse(res.data);
}

export async function fetchActuatorHealth(): Promise<{
  status: string;
  checkedAt: string;
}> {
  try {
    const res = await apiClient.get<{ status?: string }>("/actuator/health", {
      baseURL: "",
    });
    return {
      status: res.data?.status || "UP",
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return {
      status: "DEGRADED",
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function fetchHotelProfile(): Promise<PlatformHotel> {
  const res = await apiClient.get<unknown>("/hotel");
  return PlatformHotelSchema.parse(res.data);
}

export async function fetchHotelSettings(
  hotelId: string,
): Promise<BackendHotelSettings> {
  const res = await apiClient.get<unknown>(
    `/hotel/${encodeURIComponent(hotelId)}`,
  );
  return BackendHotelSettingsSchema.parse(res.data);
}

export async function updateHotelSettings(
  hotelId: string,
  patch: {
    cgstRate?: number;
    sgstRate?: number;
    vatRate?: number;
    receiptHeader?: string;
    receiptFooter?: string;
    selfCheckoutEnabled?: boolean;
    payAtCounterEnabled?: boolean;
  },
): Promise<BackendHotelSettings> {
  const res = await apiClient.patch<unknown>(
    `/hotel/${encodeURIComponent(hotelId)}`,
    patch,
  );
  return BackendHotelSettingsSchema.parse(res.data);
}

export async function updateHotelCore(payload: {
  name: string;
  currency: string;
  timezone: string;
  dayCutoff: string;
  receiptDetails?: Record<string, unknown>;
}): Promise<PlatformHotel> {
  const res = await apiClient.patch<unknown>("/hotel", payload);
  return PlatformHotelSchema.parse(res.data);
}

export async function listRoles(): Promise<RoleItem[]> {
  const res = await apiClient.get<unknown>("/roles");
  return z.array(RoleItemSchema).parse(res.data);
}

export async function listUsers(): Promise<StaffUserItem[]> {
  const res = await apiClient.get<unknown>("/users");
  return z.array(StaffUserItemSchema).parse(res.data);
}

export async function createStaffUser(payload: {
  username: string;
  password: string;
  roleId: string;
  kitchenStation?: KitchenStation;
}): Promise<StaffUserItem> {
  const res = await apiClient.post<unknown>("/users", payload);
  return StaffUserItemSchema.parse(res.data);
}

export async function updateStaffUser(
  userId: string,
  payload: {
    roleId?: string;
    password?: string;
    kitchenStation?: KitchenStation;
  },
): Promise<StaffUserItem> {
  const res = await apiClient.patch<unknown>(
    `/users/${encodeURIComponent(userId)}`,
    payload,
  );
  return StaffUserItemSchema.parse(res.data);
}

export async function toggleStaffUserStatus(
  userId: string,
  active: boolean,
): Promise<StaffUserItem> {
  const res = await apiClient.patch<unknown>(
    `/users/${encodeURIComponent(userId)}/status`,
    { active },
  );
  return StaffUserItemSchema.parse(res.data);
}

export async function listMenuCategories(): Promise<AdminMenuCategory[]> {
  const res = await apiClient.get<unknown>("/menu/categories", {
    params: { activeOnly: true },
  });
  return z.array(AdminMenuCategorySchema).parse(res.data);
}

export async function listAllMenuItems(): Promise<AdminMenuItem[]> {
  const res = await apiClient.get<unknown>("/menu/items/all");
  return z.array(AdminMenuItemSchema).parse(res.data);
}

export async function createMenuItem(payload: {
  categoryId: string;
  name: string;
  price: number;
  discountPercent?: number;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  kitchenStation?: KitchenStation;
}): Promise<AdminMenuItem> {
  const res = await apiClient.post<unknown>("/menu/items", payload);
  return AdminMenuItemSchema.parse(res.data);
}

export async function updateMenuItem(
  itemId: string,
  payload: {
    categoryId: string;
    name: string;
    price: number;
    discountPercent?: number;
    cgstRate?: number;
    sgstRate?: number;
    vatRate?: number;
    kitchenStation?: KitchenStation;
  },
): Promise<AdminMenuItem> {
  const res = await apiClient.patch<unknown>(
    `/menu/items/${encodeURIComponent(itemId)}`,
    payload,
  );
  return AdminMenuItemSchema.parse(res.data);
}

export async function toggleMenuItemAvailability(
  itemId: string,
  available: boolean,
): Promise<AdminMenuItem> {
  const res = await apiClient.patch<unknown>(
    `/menu/items/${encodeURIComponent(itemId)}/availability`,
    { available },
  );
  return AdminMenuItemSchema.parse(res.data);
}

export async function listTables(): Promise<AdminDiningTable[]> {
  const res = await apiClient.get<unknown>("/tables");
  return z.array(AdminDiningTableSchema).parse(res.data);
}

export async function createTable(payload: {
  tableCode: string;
  label: string;
}): Promise<AdminDiningTable> {
  const res = await apiClient.post<unknown>("/tables", payload);
  return AdminDiningTableSchema.parse(res.data);
}

export async function toggleTableStatus(
  tableId: string,
  active: boolean,
): Promise<AdminDiningTable> {
  const res = await apiClient.patch<unknown>(
    `/tables/${encodeURIComponent(tableId)}/status`,
    { active },
  );
  return AdminDiningTableSchema.parse(res.data);
}

export async function rotateTableQr(
  tableId: string,
): Promise<AdminDiningTable> {
  const res = await apiClient.post<unknown>(
    `/tables/${encodeURIComponent(tableId)}/rotate-qr`,
  );
  return AdminDiningTableSchema.parse(res.data);
}

export async function fetchQrBatchStickers(
  customerWebOrigin = import.meta.env.VITE_CUSTOMER_WEB_ORIGIN ||
    "http://localhost:5174",
): Promise<QrBatchSticker[]> {
  const res = await apiClient.get<unknown>("/tables/qr-batch");
  const rows = z.array(BackendQrBatchItemSchema).parse(res.data);
  const baseOrigin = customerWebOrigin.replace(/\/+$/, "");
  return rows.map((row) => {
    const hasTokenInPath = /[?&]qr_token=/.test(row.customerPath);
    const pathWithToken =
      !hasTokenInPath && row.qrToken
        ? `${row.customerPath}${row.customerPath.includes("?") ? "&" : "?"}qr_token=${encodeURIComponent(row.qrToken)}`
        : row.customerPath;
    const fullUrl = /^https?:\/\//i.test(pathWithToken)
      ? pathWithToken
      : `${baseOrigin}${pathWithToken.startsWith("/") ? "" : "/"}${pathWithToken}`;
    return {
      tableCode: row.tableCode,
      label: row.label,
      qrToken: row.qrToken ?? null,
      customerPath: pathWithToken,
      fullUrl,
    };
  });
}

export async function listDevices(): Promise<BackendDeviceStatus[]> {
  const res = await apiClient.get<unknown>("/devices");
  return z.array(BackendDeviceStatusSchema).parse(res.data);
}

export async function fetchDailySales(date: string): Promise<DailySalesReport> {
  const res = await apiClient.get<unknown>("/reports/daily-sales", {
    params: { date },
  });
  return DailySalesReportSchema.parse(res.data);
}

export async function listOrders(page = 0, size = 50): Promise<AdminOrderSummary[]> {
  const res = await apiClient.get<{ content?: unknown[] } | unknown[]>("/orders", {
    params: { page, size },
  });
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.content)
      ? res.data.content
      : [];
  return z.array(AdminOrderSummarySchema).parse(rawList);
}

export async function listOrderFeedback(): Promise<OrderFeedback[]> {
  try {
    const res = await apiClient.get<unknown>("/feedback");
    return z.array(OrderFeedbackSchema).parse(res.data);
  } catch {
    return [];
  }
}

export async function listAuditRecords(
  page = 0,
  size = 50,
): Promise<AuditRecord[]> {
  const res = await apiClient.get<unknown>("/audit", {
    params: { page, size },
  });
  if (Array.isArray(res.data)) {
    return z.array(AuditRecordSchema).parse(res.data);
  }
  return PageAuditSchema.parse(res.data).content;
}

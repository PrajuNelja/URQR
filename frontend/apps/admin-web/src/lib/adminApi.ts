import axios from "axios";
import { z } from "zod";
import {
  AuditRecordSchema,
  AuthResponseSchema,
  FeedbackReportSchema,
  KitchenStationSchema,
  LoginRequestSchema,
  PlatformHotelSchema,
  type AuditRecord,
  type AuthResponse,
  type FeedbackReport,
  type KitchenStation,
  type LoginRequest,
  type PlatformHotel,
} from "@urqr/types";
import { apiClient } from "./apiClient";
import { triggerFileDownload, type QrBatchSticker } from "./qrSvg";
import { ADMIN_COPY } from "./adminCopy";
import { useAdminAuthStore } from "../stores/adminAuthStore";

export function formatAdminApiError(
  error: unknown,
  fallback: string = ADMIN_COPY.common.requestFailed,
): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 403) {
      return ADMIN_COPY.common.unauthorized;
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
  activeChairCount: z.number().int().nonnegative(),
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
  name: z.string().trim().min(1, ADMIN_COPY.validation.hotelNameRequired).max(160),
  code: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/,
      ADMIN_COPY.validation.hotelCodeFormat,
    ),
  timezone: z.string().trim().min(1, ADMIN_COPY.validation.timezoneRequired),
  currency: z.string().trim().length(3, ADMIN_COPY.validation.currencyIso),
  owner: z.discriminatedUnion("mode", [
    z.object({
      mode: z.literal("NEW"),
      groupName: z.string().trim().max(120).optional(),
      username: z.string().trim().min(1, "Property Admin username is required").max(80),
      password: z.string().min(8, ADMIN_COPY.validation.passwordMin8).max(72),
      fullName: z.string().trim().max(120).optional(),
      email: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
    }),
    z.object({
      mode: z.literal("EXISTING"),
      propertyAdminId: z.string().trim().min(1, "Select an existing Property Admin"),
    }),
  ]),
  initialSettings: z.object({
    cgstRate: z.number().min(0).max(28),
    sgstRate: z.number().min(0).max(28),
    vatRate: z.number().min(0).max(28),
  }),
});
export type CreateWizardHotelRequest = z.infer<
  typeof CreateWizardHotelRequestSchema
>;

export const CreateWizardHotelResponseSchema = z.object({
  hotelId: z.string().min(1),
  hotelGroupId: z.string().min(1),
  propertyAdminId: z.string().min(1),
  propertyAdminUsername: z.string().min(1),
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

export const PaymentBreakdownItemSchema = z.object({
  method: z.string().min(1),
  amount: z.number().nonnegative(),
  orderCount: z.number().int().nonnegative(),
});
export type PaymentBreakdownItem = z.infer<typeof PaymentBreakdownItemSchema>;

export const DailySalesReportSchema = z.object({
  businessDate: z.string().min(1),
  currency: z.string().min(1),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  totalPayments: z.number().nonnegative(),
  ordersWithPayments: z.number().int().nonnegative(),
  paymentBreakdown: z.array(PaymentBreakdownItemSchema).optional().default([]),
  cancelledOrders: z.number().int().nonnegative().optional().default(0),
  refundedAmount: z.number().nonnegative().optional().default(0),
  totalTaxCollected: z.number().nonnegative().optional().default(0),
  cgst: z.number().nonnegative().optional().default(0),
  sgst: z.number().nonnegative().optional().default(0),
  vat: z.number().nonnegative().optional().default(0),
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

export const PropertyAdminHotelSummarySchema = z.object({
  hotelId: z.string().min(1),
  name: z.string().min(1),
  status: z.string().min(1),
  currencyCode: z.string().length(3),
  timezone: z.string().min(1),
});
export type PropertyAdminHotelSummary = z.infer<
  typeof PropertyAdminHotelSummarySchema
>;

export const PropertyAdminAuthResponseSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.string().optional(),
  expiresAt: z.string().optional(),
  refreshToken: z.string().nullable().optional(),
  refreshExpiresAt: z.string().nullable().optional(),
  userId: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string().nullable().optional(),
  role: z.string().min(1),
  hotelGroupId: z.string().min(1),
  hotels: z.array(PropertyAdminHotelSummarySchema).default([]),
});
export type PropertyAdminAuthResponse = z.infer<
  typeof PropertyAdminAuthResponseSchema
>;

export async function loginPropertyAdmin(
  payload: LoginRequest,
): Promise<PropertyAdminAuthResponse> {
  const valid = LoginRequestSchema.parse(payload);
  const res = await apiClient.post<unknown>("/property-admin/auth/login", valid);
  return PropertyAdminAuthResponseSchema.parse(res.data);
}

export async function listPropertyAdminHotels(): Promise<
  PropertyAdminHotelSummary[]
> {
  const res = await apiClient.get<unknown>("/property-admin/hotels");
  return z.array(PropertyAdminHotelSummarySchema).parse(res.data);
}

export async function listPropertyAdminRoles(): Promise<RoleItem[]> {
  const res = await apiClient.get<unknown>("/property-admin/roles");
  return z.array(RoleItemSchema).parse(res.data);
}

export const SaasPlanSchema = z.object({
  planCode: z.string(),
  displayName: z.string(),
  description: z.string(),
  monthlyPricePaise: z.number().nullable(),
  annualPricePaise: z.number().nullable(),
  maxHotels: z.number().int().nullable(),
  maxActiveChairsPerHotel: z.number().int().nullable(),
  maxManagersPerHotel: z.number().int().nullable().optional().default(null),
  maxStaffPerHotel: z.number().int().nullable().optional().default(null),
  trialDays: z.number().int(),
  enabledModules: z.array(z.string()),
  razorpayMonthlyPlanId: z.string().nullable(),
  razorpayAnnualPlanId: z.string().nullable(),
  published: z.boolean(),
  razorpayConfigured: z.boolean(),
  manualPlanActivationEnabled: z.boolean(),
});
export type SaasPlan = z.infer<typeof SaasPlanSchema>;

export const ChainAnalyticsTenderSchema = z.object({
  method: z.string(),
  amount: z.number(),
  orderCount: z.number().int().nonnegative(),
});
export const ChainAnalyticsTopItemSchema = z.object({
  key: z.string(),
  itemName: z.string(),
  quantity: z.number().int().nonnegative(),
  salesExTax: z.number(),
  taxTotal: z.number(),
});
export const ChainAnalyticsOutletSchema = z.object({
  hotelId: z.string(),
  hotelName: z.string(),
  currencyCode: z.string().length(3),
  timezone: z.string(),
  paidOrderCount: z.number().int().nonnegative(),
  cancelledOrderCount: z.number().int().nonnegative(),
  grossSales: z.number(),
  netSales: z.number(),
  netSalesExTax: z.number().optional(),
  refundedAmount: z.number(),
  taxTotal: z.number(),
  discountTotal: z.number(),
  chairTurns: z.number().int().nonnegative(),
  averageChairTurnSeconds: z.number().nonnegative(),
  expectedCash: z.number().optional().default(0),
  countedCash: z.number().nullable().optional(),
  cashVariance: z.number().nullable().optional(),
  hasCashCount: z.boolean().optional().default(false),
  tenders: z.array(ChainAnalyticsTenderSchema),
  topItems: z.array(ChainAnalyticsTopItemSchema),
});
export const ChainAnalyticsReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  generatedAt: z.string(),
  outlets: z.array(ChainAnalyticsOutletSchema),
  pendingRollupDays: z.number().int().nonnegative().optional().default(0),
  chainTopItems: z.array(z.object({
    key: z.string(),
    itemName: z.string(),
    currencyCode: z.string().length(3),
    quantity: z.number().int().nonnegative(),
    salesExTax: z.number(),
    taxTotal: z.number(),
    outletCount: z.number().int().nonnegative(),
  })).default([]),
});
export type ChainAnalyticsReport = z.infer<typeof ChainAnalyticsReportSchema>;

export async function fetchPropertyGroupChainAnalytics(
  from: string,
  to: string,
): Promise<ChainAnalyticsReport> {
  const res = await apiClient.get<unknown>("/property-admin/analytics/chain", {
    params: { from, to },
  });
  return ChainAnalyticsReportSchema.parse(res.data);
}

export async function downloadPropertyGroupChainAnalyticsCsv(
  from: string,
  to: string,
): Promise<void> {
  const res = await apiClient.get<string>("/property-admin/analytics/chain/export", {
    params: { from, to },
    responseType: "text",
  });
  triggerFileDownload(`chain-analytics-${from}-to-${to}.csv`, res.data, "text/csv;charset=utf-8");
}

export async function recordPropertyGroupCashClose(input: {
  hotelId: string;
  businessDate: string;
  countedCash: number;
}): Promise<void> {
  await apiClient.put<void>("/property-admin/analytics/chain/cash-close", input);
}

export const SaasBillingProfileSchema = z.object({
  legalName: z.string(),
  billingEmail: z.string(),
  phoneE164: z.string(),
  gstin: z.string().nullable(),
  addressLine: z.string().nullable(),
  stateCode: z.string().nullable(),
  postalCode: z.string().nullable(),
  providerCustomerId: z.string().nullable(),
});
export type SaasBillingProfile = z.infer<typeof SaasBillingProfileSchema>;

export const SaasSubscriptionSchema = z.object({
  hotelGroupId: z.string(),
  planCode: z.string(),
  planName: z.string(),
  billingInterval: z.string(),
  status: z.string(),
  baseAmountPaise: z.number(),
  providerSubscriptionId: z.string().nullable(),
  currentPeriodStart: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  graceEndsAt: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  pendingPlanCode: z.string().nullable(),
  pendingInterval: z.string().nullable(),
  checkoutUrl: z.string().nullable(),
  version: z.number().int(),
  maxHotels: z.number().int().nullable(),
  maxActiveChairsPerHotel: z.number().int().nullable(),
  maxManagersPerHotel: z.number().int().nullable().optional().default(null),
  maxStaffPerHotel: z.number().int().nullable().optional().default(null),
});
export type SaasSubscription = z.infer<typeof SaasSubscriptionSchema>;

export const SaasHotelQuotaSchema = z.object({
  hotelId: z.string(),
  hotelName: z.string(),
  hotelStatus: z.string(),
  activeChairs: z.number().int().nonnegative(),
  chairAllowance: z.number().int().nullable(),
  softLockedChairs: z.number().int().nonnegative(),
  quotaMultiplier: z.number(),
  activeManagers: z.number().int().nonnegative().optional().default(0),
  managerAllowance: z.number().int().nullable().optional().default(null),
  activeStaff: z.number().int().nonnegative().optional().default(0),
  staffAllowance: z.number().int().nullable().optional().default(null),
});
export const SaasInvoiceSchema = z.object({
  id: z.string(),
  invoiceNumber: z.string(),
  providerInvoiceId: z.string().nullable(),
  billingInterval: z.string(),
  periodStart: z.string().nullable(),
  periodEnd: z.string().nullable(),
  taxableAmountPaise: z.number(),
  gstRateBasisPoints: z.number().int(),
  gstAmountPaise: z.number(),
  totalAmountPaise: z.number(),
  sacCode: z.string(),
  buyerGstin: z.string().nullable(),
  createdAt: z.string(),
});
export const SaasDunningNoticeSchema = z.object({
  id: z.string(),
  stage: z.string(),
  dueAt: z.string(),
  displayedAt: z.string().nullable(),
  deliveryStatus: z.string(),
});
export const SaasBillingOverviewSchema = z.object({
  hotelGroupId: z.string(),
  groupName: z.string(),
  billingProfile: SaasBillingProfileSchema.nullable(),
  subscription: SaasSubscriptionSchema.nullable(),
  hotelQuotas: z.array(SaasHotelQuotaSchema),
  invoices: z.array(SaasInvoiceSchema),
  dueNotices: z.array(SaasDunningNoticeSchema),
  totalActiveChairs: z.number().int().nonnegative(),
  gstRateBasisPoints: z.number().int(),
  sacCode: z.string(),
});
export type SaasBillingOverview = z.infer<typeof SaasBillingOverviewSchema>;

export async function fetchPropertySaasBilling(): Promise<SaasBillingOverview> {
  const res = await apiClient.get<unknown>("/property-admin/billing");
  return SaasBillingOverviewSchema.parse(res.data);
}

export async function listPropertySaasPlans(): Promise<SaasPlan[]> {
  const res = await apiClient.get<unknown>("/property-admin/billing/plans");
  return z.array(SaasPlanSchema).parse(res.data);
}

export async function savePropertySaasBillingProfile(payload: {
  legalName: string;
  billingEmail: string;
  phoneE164: string;
  gstin: string | null;
  addressLine: string | null;
  stateCode: string | null;
  postalCode: string | null;
}): Promise<SaasBillingProfile> {
  const res = await apiClient.put<unknown>("/property-admin/billing/profile", payload);
  return SaasBillingProfileSchema.parse(res.data);
}

export async function startPropertySaasCheckout(payload: {
  password: string;
  planCode: string;
  billingInterval: "MONTHLY" | "ANNUAL";
  startTrial: boolean;
}): Promise<{ checkoutUrl: string; status: string; planCode: string; billingInterval: string; trialEndsAt: string | null }> {
  const res = await apiClient.post<unknown>("/property-admin/billing/checkout", payload);
  return z.object({
    checkoutUrl: z.string().url(), status: z.string(), planCode: z.string(),
    billingInterval: z.string(), trialEndsAt: z.string().nullable(),
  }).parse(res.data);
}

export async function activatePropertySaasPlanForTesting(payload: {
  password: string;
  planCode: string;
  billingInterval: "MONTHLY" | "ANNUAL";
}): Promise<{ planCode: string; planName: string; billingInterval: string; status: string; paymentRequired: boolean }> {
  const res = await apiClient.post<unknown>("/property-admin/billing/activate-for-testing", payload);
  return z.object({
    planCode: z.string(), planName: z.string(), billingInterval: z.string(),
    status: z.string(), paymentRequired: z.boolean(),
  }).parse(res.data);
}

export async function changePropertySaasPlan(payload: {
  password: string;
  planCode: string;
  billingInterval: "MONTHLY" | "ANNUAL";
  atCycleEnd: boolean;
}): Promise<{ planCode: string; billingInterval: string; atCycleEnd: boolean; downgrade: boolean; estimatedProratedTotalPaise: number; message: string }> {
  const res = await apiClient.post<unknown>("/property-admin/billing/change-plan", payload);
  return z.object({
    planCode: z.string(), billingInterval: z.string(), atCycleEnd: z.boolean(),
    downgrade: z.boolean(), estimatedProratedTotalPaise: z.number(), message: z.string(),
  }).parse(res.data);
}

export async function cancelPropertySaasPlan(payload: {
  password: string;
  atPeriodEnd: boolean;
}): Promise<void> {
  await apiClient.post("/property-admin/billing/cancel", payload);
}

export async function dismissPropertyBillingNotice(noticeId: string): Promise<void> {
  await apiClient.post(`/property-admin/billing/notices/${encodeURIComponent(noticeId)}/read`);
}

export async function listPlatformSaasPlans(): Promise<SaasPlan[]> {
  const res = await apiClient.get<unknown>("/platform/saas-plans");
  return z.array(SaasPlanSchema).parse(res.data);
}

export async function configurePlatformSaasPlan(
  planCode: string,
  payload: Omit<SaasPlan, "planCode" | "razorpayMonthlyPlanId" | "razorpayAnnualPlanId" | "razorpayConfigured" | "manualPlanActivationEnabled">,
): Promise<SaasPlan> {
  const res = await apiClient.put<unknown>(`/platform/saas-plans/${encodeURIComponent(planCode)}`, payload);
  return SaasPlanSchema.parse(res.data);
}

export async function setPlatformHotelChairMultiplier(
  hotelId: string,
  chairQuotaMultiplier: number,
): Promise<void> {
  await apiClient.put(`/platform/saas-plans/hotels/${encodeURIComponent(hotelId)}/chair-quota`, {
    chairQuotaMultiplier,
  });
}

export async function getPlatformHotelChairMultiplier(
  hotelId: string,
): Promise<{ hotelId: string; chairQuotaMultiplier: number }> {
  const res = await apiClient.get<unknown>(
    `/platform/saas-plans/hotels/${encodeURIComponent(hotelId)}/chair-quota`,
  );
  return z.object({
    hotelId: z.string(),
    chairQuotaMultiplier: z.number().min(0.25).max(10),
  }).parse(res.data);
}

export interface LogoutPropertyAdminOptions {
  allSessions?: boolean;
}

export async function logoutPropertyAdmin(
  options?: LogoutPropertyAdminOptions,
): Promise<void> {
  // Callers sign out locally right after firing this request, so capture the
  // bearer token now instead of relying on the async request interceptor.
  const accessToken = useAdminAuthStore.getState().accessToken;
  await apiClient.post(
    "/property-admin/auth/logout",
    options?.allSessions ? { allSessions: true } : {},
    accessToken
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : undefined,
  );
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
  const res = await apiClient.post<unknown>("/platform/hotels/onboard", {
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

export const HotelGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: z.string().min(1),
  hotelCount: z.number().int().nonnegative(),
});
export type HotelGroup = z.infer<typeof HotelGroupSchema>;

export const HotelGroupHotelSchema = z.object({
  hotelId: z.string().min(1),
  name: z.string().min(1),
  status: z.string().min(1),
  currencyCode: z.string().length(3),
  timezone: z.string().min(1),
});
export type HotelGroupHotel = z.infer<typeof HotelGroupHotelSchema>;

export const PropertyAdminItemSchema = z.object({
  id: z.string().min(1),
  hotelGroupId: z.string().min(1),
  username: z.string().min(1),
  fullName: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  status: z.string().min(1),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type PropertyAdminItem = z.infer<typeof PropertyAdminItemSchema>;

export interface PlatformHotelGroupDetails extends HotelGroup {
  hotels: HotelGroupHotel[];
  propertyAdmins: PropertyAdminItem[];
}

export async function listPlatformHotelGroups(): Promise<HotelGroup[]> {
  const res = await apiClient.get<unknown>("/platform/hotel-groups");
  return z.array(HotelGroupSchema).parse(res.data);
}

export async function createPlatformHotelGroup(
  name: string,
): Promise<HotelGroup> {
  const res = await apiClient.post<unknown>("/platform/hotel-groups", {
    name: name.trim(),
  });
  return HotelGroupSchema.parse(res.data);
}

export async function updatePlatformHotelGroupStatus(
  groupId: string,
  status: "ACTIVE" | "SUSPENDED",
): Promise<HotelGroup> {
  const res = await apiClient.patch<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}`,
    { status },
  );
  return HotelGroupSchema.parse(res.data);
}

export async function listGroupHotels(
  groupId: string,
): Promise<HotelGroupHotel[]> {
  const res = await apiClient.get<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels`,
  );
  return z.array(HotelGroupHotelSchema).parse(res.data);
}

export async function linkHotelToGroup(
  groupId: string,
  hotelId: string,
): Promise<void> {
  await apiClient.post(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels/${encodeURIComponent(hotelId)}`,
  );
}

export async function unlinkHotelFromGroup(
  groupId: string,
  hotelId: string,
): Promise<void> {
  await apiClient.delete(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels/${encodeURIComponent(hotelId)}`,
  );
}

export async function listGroupPropertyAdmins(
  groupId: string,
): Promise<PropertyAdminItem[]> {
  const res = await apiClient.get<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/admins`,
  );
  return z.array(PropertyAdminItemSchema).parse(res.data);
}

export async function listPlatformHotelGroupDetails(): Promise<PlatformHotelGroupDetails[]> {
  const groups = await listPlatformHotelGroups();
  return Promise.all(groups.map(async (group) => {
    const [hotels, propertyAdmins] = await Promise.all([
      listGroupHotels(group.id),
      listGroupPropertyAdmins(group.id),
    ]);
    return { ...group, hotels, propertyAdmins };
  }));
}

export async function createGroupPropertyAdmin(
  groupId: string,
  payload: {
    username: string;
    password: string;
    fullName?: string;
    email?: string;
  },
): Promise<PropertyAdminItem> {
  const res = await apiClient.post<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/admins`,
    payload,
  );
  return PropertyAdminItemSchema.parse(res.data);
}

export async function updateGroupPropertyAdminStatus(
  groupId: string,
  adminId: string,
  status: "ACTIVE" | "SUSPENDED",
): Promise<PropertyAdminItem> {
  const res = await apiClient.patch<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/admins/${encodeURIComponent(adminId)}/status`,
    { status },
  );
  return PropertyAdminItemSchema.parse(res.data);
}

export async function resetGroupPropertyAdminPassword(
  groupId: string,
  adminId: string,
  password: string,
): Promise<PropertyAdminItem> {
  const res = await apiClient.patch<unknown>(
    `/platform/hotel-groups/${encodeURIComponent(groupId)}/admins/${encodeURIComponent(adminId)}/password`,
    { password },
  );
  return PropertyAdminItemSchema.parse(res.data);
}

export interface ActuatorHealthTelemetry {
  status: string;
  checkedAt: string;
  outboxPendingCount: number | null;
  outboxFailedCount: number | null;
  centrifugoHealth: string | null;
  errorMessage?: string;
}

export interface AdminCentrifugoTelemetry {
  status: "CONNECTED" | "READY" | "DEGRADED" | "DISCONNECTED";
  detail: string;
  channel: string | null;
  expiresAt: string | null;
  checkedAt: string;
}

interface RawActuatorHealth {
  status?: string;
  outbox?: {
    pending?: number;
    pendingCount?: number;
    failed?: number;
    failedCount?: number;
    deadLetterCount?: number;
  };
  components?: {
    outbox?: {
      status?: string;
      details?: {
        pending?: number;
        pendingCount?: number;
        failed?: number;
        failedCount?: number;
        deadLetterCount?: number;
      };
    };
    centrifugo?: {
      status?: string;
    };
  };
}

export async function fetchActuatorHealth(): Promise<ActuatorHealthTelemetry> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await apiClient.get<RawActuatorHealth>("/actuator/health", {
      baseURL: "",
    });
    const outboxDetails = res.data?.components?.outbox?.details ?? res.data?.outbox;
    const rawPending =
      outboxDetails?.pendingCount ?? outboxDetails?.pending ?? null;
    const rawFailed =
      outboxDetails?.failedCount ??
      outboxDetails?.deadLetterCount ??
      outboxDetails?.failed ??
      null;
    const rawStatus = res.data?.status || "UP";
    const centrifugoHealth =
      res.data?.components?.centrifugo?.status ?? "UNKNOWN";
    return {
      status: rawStatus,
      checkedAt,
      outboxPendingCount:
        typeof rawPending === "number" && Number.isFinite(rawPending)
          ? rawPending
          : null,
      outboxFailedCount:
        typeof rawFailed === "number" && Number.isFinite(rawFailed)
          ? rawFailed
          : null,
      centrifugoHealth,
    };
  } catch (error) {
    return {
      status: "DOWN",
      checkedAt,
      outboxPendingCount: null,
      outboxFailedCount: null,
      centrifugoHealth: "DISCONNECTED",
      errorMessage: formatAdminApiError(
        error,
        ADMIN_COPY.telemetry.healthFailure,
      ),
    };
  }
}

export async function fetchCentrifugoTelemetry(options: {
  role?: string | null;
  hotelId?: string | null;
  health?: ActuatorHealthTelemetry | null;
  centrifugoStatus?: string | null;
}): Promise<AdminCentrifugoTelemetry> {
  const checkedAt = new Date().toISOString();
  const normalizedRole = options.role?.trim().toUpperCase().replace(/^ROLE_/, "");

  if (normalizedRole === "PLATFORM_ADMIN" || normalizedRole === "PROPERTY_ADMIN") {
    const actuator = options.health ?? (await fetchActuatorHealth());
    if (actuator.status === "DOWN") {
      return {
        status: "DISCONNECTED",
        detail: actuator.errorMessage || ADMIN_COPY.telemetry.brokerUnreachable,
        channel: options.hotelId ? `orders:hotel-${options.hotelId}` : null,
        expiresAt: null,
        checkedAt,
      };
    }
    const brokerStatus = (
      options.centrifugoStatus ??
      actuator.centrifugoHealth ??
      "UNKNOWN"
    )
      .trim()
      .toUpperCase();
    const channel = options.hotelId
      ? `orders:hotel-${options.hotelId}`
      : "platform:stream";
    return {
      status:
        brokerStatus === "UP"
          ? "CONNECTED"
          : brokerStatus === "DOWN"
            ? "DISCONNECTED"
            : "DEGRADED",
      detail:
        brokerStatus === "DOWN"
          ? ADMIN_COPY.telemetry.brokerReportedDown
          : `Centrifugo health: ${brokerStatus || "UNKNOWN"} · channel: ${channel}`,
      channel,
      expiresAt: null,
      checkedAt,
    };
  }

  try {
    const res = await apiClient.get<{
      connectionToken?: string;
      channel?: string;
      expiresAt?: string;
    }>("/realtime/token");
    if (!res.data?.connectionToken) {
      return {
        status: "DEGRADED",
        detail: ADMIN_COPY.telemetry.tokenMissing,
        channel: res.data?.channel ?? null,
        expiresAt: res.data?.expiresAt ?? null,
        checkedAt,
      };
    }
    return {
      status: "CONNECTED",
      detail: `Subscribed to ${res.data.channel || ADMIN_COPY.telemetry.ordersStream}`,
      channel: res.data.channel ?? null,
      expiresAt: res.data.expiresAt ?? null,
      checkedAt,
    };
  } catch (error) {
    return {
      status: "DISCONNECTED",
      detail: formatAdminApiError(
        error,
        ADMIN_COPY.telemetry.realtimeFailure,
      ),
      channel: null,
      expiresAt: null,
      checkedAt,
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
    applyToAllItems?: boolean;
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

export async function createMenuCategory(payload: {
  name: string;
}): Promise<AdminMenuCategory> {
  const res = await apiClient.post<unknown>("/menu/categories", payload);
  return AdminMenuCategorySchema.parse(res.data);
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

export const AdminChairSchema = z.object({
  id: z.string().min(1),
  hotelId: z.string().optional(),
  hotelCode: z.string().optional(),
  section: z.string().optional(),
  chairNumber: z.number().optional(),
  chairCode: z.string().min(1),
  active: z.boolean(),
  qrUrl: z.string().nullable().optional(),
  assignedWaiterId: z.string().nullable().optional(),
  assignedWaiterUsername: z.string().nullable().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type AdminChair = z.infer<typeof AdminChairSchema>;

export async function fetchHotelChairCode(): Promise<string | null> {
  const res = await apiClient.get<{ chairCode?: string | null }>(
    "/hotel/chair-code",
  );
  const code = res.data?.chairCode;
  return typeof code === "string" && code.trim()
    ? code.trim().toUpperCase()
    : null;
}

export async function setHotelChairCode(chairCode: string): Promise<string> {
  const normalized = chairCode.trim().toUpperCase();
  const res = await apiClient.post<{ chairCode: string }>("/hotel/chair-code", {
    chairCode: normalized,
  });
  return res.data.chairCode;
}

export async function listChairs(): Promise<AdminChair[]> {
  const res = await apiClient.get<unknown>("/chairs");
  return z.array(AdminChairSchema).parse(res.data);
}

export async function createChairsBulk(payload: {
  section: string;
  firstNumber: number;
  lastNumber: number;
}): Promise<AdminChair[]> {
  const res = await apiClient.post<unknown>("/chairs/bulk", payload);
  return z.array(AdminChairSchema).parse(res.data);
}

export async function rotateChairQr(chairCode: string): Promise<AdminChair> {
  const res = await apiClient.post<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/rotate-qr`,
  );
  return AdminChairSchema.parse(res.data);
}

export async function toggleChairStatus(
  chairCode: string,
  active: boolean,
): Promise<AdminChair> {
  const res = await apiClient.patch<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/status`,
    { active },
  );
  return AdminChairSchema.parse(res.data);
}

export async function assignChairWaiter(
  chairCode: string,
  waiterId: string | null,
): Promise<AdminChair> {
  const res = await apiClient.put<unknown>(
    `/chairs/${encodeURIComponent(chairCode)}/assignment`,
    { waiterId },
  );
  return AdminChairSchema.parse(res.data);
}

export async function assignChairRangeWaiters(payload: {
  fromChairCode: string;
  toChairCode: string;
  waiterId: string | null;
}): Promise<AdminChair[]> {
  const res = await apiClient.post<unknown>("/chairs/assignments", payload);
  return z.array(AdminChairSchema).parse(res.data);
}

export async function rotateTableQr(
  tableId: string,
): Promise<AdminDiningTable> {
  const res = await apiClient.post<unknown>(
    `/tables/${encodeURIComponent(tableId)}/rotate-qr`,
  );
  return AdminDiningTableSchema.parse(res.data);
}

export const STALE_DEVICE_THRESHOLD_MS = 2 * 60 * 1000;

export function isDeviceStale(
  lastSeenAt?: string | null,
  nowMs = Date.now(),
  thresholdMs = STALE_DEVICE_THRESHOLD_MS,
): boolean {
  if (!lastSeenAt) return true;
  const parsed = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed > thresholdMs;
}

export function formatDeviceLastSeenAge(
  lastSeenAt?: string | null,
  nowMs = Date.now(),
): string {
  if (!lastSeenAt) return ADMIN_COPY.common.neverSeen;
  const parsed = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsed)) return ADMIN_COPY.common.unknown;
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function normalizeCustomerWelcomePath(customerPath: string): string {
  const [pathnamePart, queryPart] = customerPath.split("?");
  const cleanedPath = pathnamePart.replace(/\/+$/, "");
  const welcomePath = cleanedPath.endsWith("/welcome")
    ? cleanedPath
    : `${cleanedPath}/welcome`;
  return queryPart ? `${welcomePath}?${queryPart}` : welcomePath;
}

export async function fetchQrBatchStickers(
  customerWebOrigin = import.meta.env.VITE_CUSTOMER_WEB_ORIGIN ||
    "https://order.neljatech.in",
): Promise<QrBatchSticker[]> {
  const res = await apiClient.get<unknown>("/tables/qr-batch");
  const rows = z.array(BackendQrBatchItemSchema).parse(res.data);
  const baseOrigin = customerWebOrigin.replace(/\/+$/, "");
  return rows.map((row) => {
    const normalizedPath = normalizeCustomerWelcomePath(row.customerPath);
    const hasTokenInPath = /[?&]qr_token=/.test(normalizedPath);
    const pathWithToken =
      !hasTokenInPath && row.qrToken
        ? `${normalizedPath}${normalizedPath.includes("?") ? "&" : "?"}qr_token=${encodeURIComponent(row.qrToken)}`
        : normalizedPath;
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

export async function fetchChairQrBatchStickers(
  customerWebOrigin = import.meta.env.VITE_CUSTOMER_WEB_ORIGIN ||
    "https://order.neljatech.in",
): Promise<QrBatchSticker[]> {
  const chairs = await listChairs();
  const baseOrigin = customerWebOrigin.replace(/\/+$/, "");
  return chairs
    .filter((chair) => chair.active && Boolean(chair.qrUrl?.trim()))
    .map((chair) => {
      const rawUrl = chair.qrUrl?.trim() ?? "";
      const fullUrl = /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : `${baseOrigin}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
      const tokenMatch = /[?&]qr_token=([^&]+)/.exec(rawUrl);
      const label =
        chair.section && chair.chairNumber !== null && chair.chairNumber !== undefined
          ? `Chair ${chair.section}${chair.chairNumber}`
          : `Chair ${chair.chairCode}`;
      return {
        tableCode: chair.chairCode,
        label,
        qrToken: tokenMatch ? decodeURIComponent(tokenMatch[1]) : null,
        customerPath: rawUrl,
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

const MAX_SALES_RANGE_DAYS = 31;

function enumerateSalesDateRange(from: string, to: string): string[] {
  if (!from && !to) return [];
  if (!from) return [to];
  if (!to || from === to) return [from];

  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [from];
  }

  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && dates.length < MAX_SALES_RANGE_DAYS) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export interface DailySalesRangeResult {
  summary: DailySalesReport;
  dailyBreakdown: DailySalesReport[];
}

export async function fetchDailySalesRange(
  from: string,
  to: string,
): Promise<DailySalesRangeResult> {
  const dates = enumerateSalesDateRange(from, to);
  if (dates.length <= 1) {
    const single = await fetchDailySales(dates[0] ?? (from || to));
    return { summary: single, dailyBreakdown: [single] };
  }

  const reports = await Promise.all(dates.map((d) => fetchDailySales(d)));
  const first = reports[0];
  const last = reports[reports.length - 1];

  const byMethod = new Map<
    string,
    { method: string; amount: number; orderCount: number }
  >();
  for (const report of reports) {
    for (const item of report.paymentBreakdown ?? []) {
      const key = item.method.toUpperCase();
      const existing = byMethod.get(key);
      if (existing) {
        existing.amount += item.amount;
        existing.orderCount += item.orderCount;
      } else {
        byMethod.set(key, {
          method: item.method,
          amount: item.amount,
          orderCount: item.orderCount,
        });
      }
    }
  }

  const summary: DailySalesReport = {
    businessDate: `${first.businessDate}..${last.businessDate}`,
    currency: first.currency,
    startsAt: first.startsAt,
    endsAt: last.endsAt,
    totalPayments: reports.reduce((sum, r) => sum + r.totalPayments, 0),
    ordersWithPayments: reports.reduce(
      (sum, r) => sum + r.ordersWithPayments,
      0,
    ),
    paymentBreakdown: Array.from(byMethod.values()),
    cancelledOrders: reports.reduce(
      (sum, r) => sum + (r.cancelledOrders ?? 0),
      0,
    ),
    refundedAmount: reports.reduce(
      (sum, r) => sum + (r.refundedAmount ?? 0),
      0,
    ),
    totalTaxCollected: reports.reduce(
      (sum, r) => sum + (r.totalTaxCollected ?? 0),
      0,
    ),
    cgst: reports.reduce((sum, r) => sum + (r.cgst ?? 0), 0),
    sgst: reports.reduce((sum, r) => sum + (r.sgst ?? 0), 0),
    vat: reports.reduce((sum, r) => sum + (r.vat ?? 0), 0),
  };

  return { summary, dailyBreakdown: reports };
}

export async function listOrders(
  pageOrOptions:
    | number
    | {
        page?: number;
        size?: number;
        from?: string;
        to?: string;
        status?: string;
      } = 0,
  sizeArg = 50,
): Promise<AdminOrderSummary[]> {
  const options =
    typeof pageOrOptions === "number"
      ? { page: pageOrOptions, size: sizeArg }
      : pageOrOptions;
  const res = await apiClient.get<{ content?: unknown[] } | unknown[]>("/orders", {
    params: {
      page: options.page ?? 0,
      size: options.size ?? 50,
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
      ...(options.status && options.status !== "ALL" ? { status: options.status } : {}),
    },
  });
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.content)
      ? res.data.content
      : [];
  return z.array(AdminOrderSummarySchema).parse(rawList);
}

export async function listOrderFeedback(
  hotelId?: string | null,
): Promise<FeedbackReport> {
  const res = await apiClient.get<unknown>("/reports/feedback", {
    params: hotelId ? { hotelId } : undefined,
  });
  return FeedbackReportSchema.parse(res.data);
}

export async function listAuditRecords(
  pageOrOptions:
    | number
    | {
        page?: number;
        size?: number;
        action?: string;
        entityType?: string;
        from?: string;
        to?: string;
      } = 0,
  sizeArg = 50,
): Promise<AuditRecord[]> {
  const options =
    typeof pageOrOptions === "number"
      ? { page: pageOrOptions, size: sizeArg }
      : pageOrOptions;
  const res = await apiClient.get<unknown>("/audit-records", {
    params: {
      page: options.page ?? 0,
      size: options.size ?? 50,
      ...(options.action && options.action !== "ALL"
        ? { action: options.action }
        : {}),
      ...(options.entityType && options.entityType !== "ALL"
        ? { entityType: options.entityType }
        : {}),
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
    },
  });
  if (Array.isArray(res.data)) {
    return z.array(AuditRecordSchema).parse(res.data);
  }
  return PageAuditSchema.parse(res.data).content;
}

export const PlatformOverviewSchema = z.object({
  orderCount: z.number(),
  grossSales: z.number(),
  activeChairs: z.number(),
  onlineBridges: z.number(),
  totalChairs: z.number(),
});
export type PlatformOverview = z.infer<typeof PlatformOverviewSchema>;

export const PlatformHotelAnalyticsSchema = z.object({
  hotelId: z.string(),
  hotelName: z.string(),
  currencyCode: z.string(),
  orderCount: z.number(),
  grossSales: z.number(),
  activeChairs: z.number(),
  totalChairs: z.number(),
});
export type PlatformHotelAnalytics = z.infer<typeof PlatformHotelAnalyticsSchema>;

export const PlatformMessageCategorySchema = z.enum([
  "GENERAL",
  "SUBSCRIPTION",
  "FESTIVAL",
  "OFFER",
]);
export type PlatformMessageCategory = z.infer<typeof PlatformMessageCategorySchema>;

export const PlatformMessageSendResponseSchema = z.object({
  messageId: z.string(),
  category: PlatformMessageCategorySchema,
  audience: z.enum(["ALL", "SELECTED"]),
  recipientCount: z.number(),
  createdAt: z.string(),
  validUntil: z.string(),
  renewBy: z.string().nullable().optional(),
});
export type PlatformMessageSendResponse = z.infer<
  typeof PlatformMessageSendResponseSchema
>;

export const PlatformAdminHotelMessageSchema = z.object({
  messageId: z.string(),
  subject: z.string(),
  body: z.string(),
  category: PlatformMessageCategorySchema,
  createdAt: z.string(),
  validUntil: z.string(),
  renewBy: z.string().nullable().optional(),
  readAt: z.string().nullable().optional(),
});
export type PlatformAdminHotelMessage = z.infer<
  typeof PlatformAdminHotelMessageSchema
>;

export const PlatformHotelRenewalConfirmationSchema = z.object({
  hotelId: z.string(),
  status: z.string(),
  clearedSubscriptionNotices: z.number(),
  confirmedAt: z.string(),
});
export type PlatformHotelRenewalConfirmation = z.infer<
  typeof PlatformHotelRenewalConfirmationSchema
>;

export const PlatformTelemetrySchema = z.object({
  pendingOutbox: z.number(),
  failedOutbox: z.number(),
  deadLetterOutbox: z.number(),
  hotelsOnline: z.number(),
  bridgesOnline: z.number(),
  bridgesOffline: z.number(),
  centrifugoStatus: z.string().optional(),
  hotelDevices: z.array(
    z.object({
      hotelId: z.string(),
      onlineDevices: z.number(),
      offlineDevices: z.number(),
    }),
  ),
});
export type PlatformTelemetry = z.infer<typeof PlatformTelemetrySchema>;

export const PlatformOutboxRetryResponseSchema = z.object({
  eventId: z.string(),
  hotelId: z.string(),
  state: z.enum(["PENDING", "PROCESSING", "DELIVERED", "DEAD"]),
  attempts: z.number(),
  nextAttemptAt: z.string().nullable().optional(),
});
export type PlatformOutboxRetryResponse = z.infer<
  typeof PlatformOutboxRetryResponseSchema
>;

export async function fetchPlatformOverview(): Promise<PlatformOverview> {
  const res = await apiClient.get<unknown>("/platform/analytics/overview");
  return PlatformOverviewSchema.parse(res.data);
}

export async function fetchPlatformHotelAnalytics(
  hotelId: string,
): Promise<PlatformHotelAnalytics> {
  const res = await apiClient.get<unknown>(
    `/platform/analytics/hotels/${encodeURIComponent(hotelId)}`,
  );
  return PlatformHotelAnalyticsSchema.parse(res.data);
}

export async function sendPlatformMessage(payload: {
  subject: string;
  body: string;
  category: PlatformMessageCategory;
  sendToAll: boolean;
  hotelIds: string[];
  validUntil: string;
  renewBy?: string;
}): Promise<PlatformMessageSendResponse> {
  const res = await apiClient.post<unknown>("/platform/messages", payload);
  return PlatformMessageSendResponseSchema.parse(res.data);
}

export async function listPlatformHotelMessages(
  hotelId: string,
): Promise<PlatformAdminHotelMessage[]> {
  const res = await apiClient.get<unknown>(
    `/platform/messages/hotels/${encodeURIComponent(hotelId)}`,
  );
  return z.array(PlatformAdminHotelMessageSchema).parse(res.data);
}

export async function confirmHotelRenewal(
  hotelId: string,
): Promise<PlatformHotelRenewalConfirmation> {
  const res = await apiClient.post<unknown>(
    `/platform/hotels/${encodeURIComponent(hotelId)}/renewal-confirmation`,
  );
  return PlatformHotelRenewalConfirmationSchema.parse(res.data);
}

export async function fetchPlatformTelemetry(): Promise<PlatformTelemetry> {
  const res = await apiClient.get<unknown>("/platform/telemetry");
  return PlatformTelemetrySchema.parse(res.data);
}

export async function retryPlatformOutbox(
  eventId: string,
): Promise<PlatformOutboxRetryResponse> {
  const res = await apiClient.post<unknown>(
    `/platform/outbox/${encodeURIComponent(eventId)}/retry`,
  );
  return PlatformOutboxRetryResponseSchema.parse(res.data);
}

export async function listPlatformAuditRecords(params: {
  page?: number;
  size?: number;
  hotelId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
} = {}): Promise<AuditRecord[]> {
  const res = await apiClient.get<unknown>("/platform/audit-records", {
    params: {
      page: params.page ?? 0,
      size: params.size ?? 50,
      ...(params.hotelId ? { hotelId: params.hotelId } : {}),
      ...(params.action ? { action: params.action } : {}),
      ...(params.entityType ? { entityType: params.entityType } : {}),
      ...(params.from ? { from: params.from } : {}),
      ...(params.to ? { to: params.to } : {}),
    },
  });
  if (Array.isArray(res.data)) {
    return z.array(AuditRecordSchema).parse(res.data);
  }
  return PageAuditSchema.parse(res.data).content;
}

export const AdminKitchenStationSchema = z.object({
  code: z.string().min(2).max(32),
  label: z.string().min(1).max(80),
  active: z.boolean(),
  sortOrder: z.number().int().optional().default(0),
});
export type AdminKitchenStation = z.infer<typeof AdminKitchenStationSchema>;

export async function listKitchenStations(
  includeInactive = false,
): Promise<AdminKitchenStation[]> {
  const res = await apiClient.get<unknown>("/kitchen/stations", {
    params: includeInactive ? { includeInactive: true } : undefined,
  });
  return z.array(AdminKitchenStationSchema).parse(res.data);
}

export async function createKitchenStation(payload: {
  code: string;
  label: string;
}): Promise<AdminKitchenStation> {
  const res = await apiClient.post<unknown>("/kitchen/stations", payload);
  return AdminKitchenStationSchema.parse(res.data);
}

export async function updateKitchenStation(
  code: string,
  payload: { label?: string; active?: boolean },
): Promise<AdminKitchenStation> {
  const res = await apiClient.patch<unknown>(
    `/kitchen/stations/${encodeURIComponent(code)}`,
    payload,
  );
  return AdminKitchenStationSchema.parse(res.data);
}

export const HotelPackageCodeSchema = z.enum([
  "CUSTOMER_QR_BASIC",
  "CUSTOM",
  "WAITER_SINGLE",
  "MANAGER_SINGLE",
  "CUSTOMER_KITCHEN",
  "KITCHEN_MANAGER",
  "CUSTOMER_MANAGER",
  "WAITER_DUAL_KITCHEN",
  "WAITER_DUAL_MANAGER",
  "KITCHEN_WAITER_DUAL_MANAGER",
  "CUSTOMER_WAITER_DUAL_MANAGER",
  "ALL_IN_ONE_FLAGSHIP",
]);
export type HotelPackageCode = z.infer<typeof HotelPackageCodeSchema>;

export const HOTEL_MODULE_OPTIONS = [
  { code: "CUSTOMER_QR", label: "Customer QR" },
  { code: "WAITER_MOBILE", label: "Waiter Mobile" },
  { code: "WAITER_TABLET", label: "Waiter Tablet" },
  { code: "KITCHEN_KDS", label: "Kitchen KDS" },
  { code: "MANAGER_POS", label: "Manager POS" },
] as const;

export type HotelModuleCode = (typeof HOTEL_MODULE_OPTIONS)[number]["code"];

export const HOTEL_PACKAGE_CATALOG: ReadonlyArray<{
  code: HotelPackageCode;
  name: string;
  priceInr: number;
  modules: HotelModuleCode[];
}> = [
  {
    code: "CUSTOMER_QR_BASIC",
    name: "Customer QR, Menu Display, Rating",
    priceInr: 7999,
    modules: ["CUSTOMER_QR"],
  },
  {
    code: "CUSTOM",
    name: "Custom",
    priceInr: 10999,
    modules: ["CUSTOMER_QR"],
  },
  {
    code: "WAITER_SINGLE",
    name: "Waiter",
    priceInr: 13999,
    modules: ["WAITER_MOBILE"],
  },
  {
    code: "MANAGER_SINGLE",
    name: "Manager",
    priceInr: 14999,
    modules: ["MANAGER_POS"],
  },
  {
    code: "CUSTOMER_KITCHEN",
    name: "Customer and Kitchen",
    priceInr: 17999,
    modules: ["CUSTOMER_QR", "KITCHEN_KDS"],
  },
  {
    code: "KITCHEN_MANAGER",
    name: "Kitchen and Manager",
    priceInr: 18499,
    modules: ["KITCHEN_KDS", "MANAGER_POS"],
  },
  {
    code: "CUSTOMER_MANAGER",
    name: "Customer + Manager",
    priceInr: 19999,
    modules: ["CUSTOMER_QR", "MANAGER_POS"],
  },
  {
    code: "WAITER_DUAL_KITCHEN",
    name: "Waiter Mobile and Tablet, Kitchen",
    priceInr: 26999,
    modules: ["WAITER_MOBILE", "WAITER_TABLET", "KITCHEN_KDS"],
  },
  {
    code: "WAITER_DUAL_MANAGER",
    name: "Waiter Mobile and Tablet, Manager",
    priceInr: 28999,
    modules: ["WAITER_MOBILE", "WAITER_TABLET", "MANAGER_POS"],
  },
  {
    code: "KITCHEN_WAITER_DUAL_MANAGER",
    name: "Kitchen, Waiter Tablet & Mobile, Manager",
    priceInr: 37999,
    modules: ["WAITER_MOBILE", "WAITER_TABLET", "KITCHEN_KDS", "MANAGER_POS"],
  },
  {
    code: "CUSTOMER_WAITER_DUAL_MANAGER",
    name: "Customer, Waiter Mobile & Tablet, Manager",
    priceInr: 39999,
    modules: ["CUSTOMER_QR", "WAITER_MOBILE", "WAITER_TABLET", "MANAGER_POS"],
  },
  {
    code: "ALL_IN_ONE_FLAGSHIP",
    name: "All-In-One Flagship Suite",
    priceInr: 49999,
    modules: [
      "CUSTOMER_QR",
      "WAITER_MOBILE",
      "WAITER_TABLET",
      "KITCHEN_KDS",
      "MANAGER_POS",
    ],
  },
];

export const HotelPackageStateSchema = z.object({
  hotelId: z.string(),
  packageCode: z.string(),
  packageName: z.string(),
  packagePriceInr: z.number(),
  enabledModules: z.array(z.string()),
});
export type HotelPackageState = z.infer<typeof HotelPackageStateSchema>;

export async function fetchPlatformHotelPackage(
  hotelId: string,
): Promise<HotelPackageState> {
  const res = await apiClient.get<unknown>(
    `/platform/hotels/${encodeURIComponent(hotelId)}/package`,
  );
  return HotelPackageStateSchema.parse(res.data);
}

export async function updatePlatformHotelPackage(
  hotelId: string,
  packageCode: HotelPackageCode,
  enabledModules?: HotelModuleCode[],
): Promise<HotelPackageState> {
  const res = await apiClient.put<unknown>(
    `/platform/hotels/${encodeURIComponent(hotelId)}/package`,
    enabledModules && enabledModules.length > 0
      ? { packageCode, enabledModules }
      : { packageCode },
  );
  return HotelPackageStateSchema.parse(res.data);
}

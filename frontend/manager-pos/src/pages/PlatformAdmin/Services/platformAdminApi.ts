import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { resolvePosApiBaseUrl } from "../../../lib/apiClient";
import type {
  AuditQuery,
  CreateHotelRequest,
  CreateHotelResponse,
  CreateHotelStaffRequest,
  HotelQuery,
  PlatformAuditPage,
  PlatformAuthResponse,
  PlatformDevice,
  PlatformFeedbackSummary,
  PlatformGroupHotel,
  PlatformGroupLinkResponse,
  PlatformHotelGroup,
  PlatformHotelPage,
  PlatformHotelResponse,
  PlatformHotelStaffResponse,
  PlatformHotelSummary,
  PlatformAdminHotelMessage,
  PlatformHotelAnalytics,
  PlatformHotelRenewalConfirmation,
  PlatformMessageSendRequest,
  PlatformMessageSendResponse,
  PlatformOverview,
  PlatformOutboxRetryResponse,
  PlatformTelemetry,
} from "../Types/platformAdmin.types";

const ACCESS_KEY = "urqr_platform_admin_access_token";
const REFRESH_KEY = "urqr_platform_admin_refresh_token";
const USERNAME_KEY = "urqr_platform_admin_username";

const baseURL = resolvePosApiBaseUrl().replace(/\/$/, "");
const client = axios.create({ baseURL, timeout: 15000 });
let refreshPromise: Promise<string> | null = null;

export function getPlatformAccessToken(): string | null {
  return typeof localStorage === "undefined" ? null : localStorage.getItem(ACCESS_KEY);
}

export function hasPlatformSession(): boolean {
  return Boolean(getPlatformAccessToken());
}

export function getPlatformUsername(): string {
  return typeof localStorage === "undefined" ? "Platform Admin" : localStorage.getItem(USERNAME_KEY) ?? "Platform Admin";
}

export function clearPlatformSession(): void {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USERNAME_KEY);
  }
}

function savePlatformSession(auth: PlatformAuthResponse): void {
  localStorage.setItem(ACCESS_KEY, auth.accessToken);
  localStorage.setItem(REFRESH_KEY, auth.refreshToken);
  localStorage.setItem(USERNAME_KEY, auth.username);
}

client.interceptors.request.use((config) => {
  const requestUrl = config.url ?? "";
  if (requestUrl.includes("/platform/auth/login") || requestUrl.includes("/platform/auth/refresh")) {
    return config;
  }
  const token = getPlatformAccessToken();
  if (token) config.headers.set("Authorization", `Bearer ${token}`);
  return config;
});

client.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { _platformRetried?: boolean }) | undefined;
    const requestUrl = config?.url ?? "";
    if (
      error.response?.status !== 401 ||
      !config ||
      config._platformRetried ||
      requestUrl.includes("/platform/auth/login") ||
      requestUrl.includes("/platform/auth/refresh")
    ) {
      return Promise.reject(error);
    }

    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) {
      clearPlatformSession();
      window.dispatchEvent(new CustomEvent("urqr:platform-session-expired"));
      return Promise.reject(error);
    }

    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post<PlatformAuthResponse>(`${baseURL}/platform/auth/refresh`, { refreshToken }, { timeout: 15000 })
          .then(({ data }) => {
            savePlatformSession(data);
            return data.accessToken;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }
      const token = await refreshPromise;
      config._platformRetried = true;
      config.headers.set("Authorization", `Bearer ${token}`);
      return client(config);
    } catch (refreshError) {
      clearPlatformSession();
      window.dispatchEvent(new CustomEvent("urqr:platform-session-expired"));
      return Promise.reject(refreshError);
    }
  },
);

function queryParams(values: Record<string, string | number | undefined | null>): URLSearchParams {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value));
    }
  });
  return params;
}

export const platformAdminApi = {
  async login(username: string, password: string): Promise<PlatformAuthResponse> {
    const { data } = await client.post<PlatformAuthResponse>("/platform/auth/login", { username, password });
    savePlatformSession(data);
    return data;
  },

  async overview(): Promise<PlatformOverview> {
    return (await client.get<PlatformOverview>("/platform/analytics/overview")).data;
  },

  async hotelAnalytics(hotelId: string): Promise<PlatformHotelAnalytics> {
    return (await client.get<PlatformHotelAnalytics>(`/platform/analytics/hotels/${encodeURIComponent(hotelId)}`)).data;
  },

  async hotels(query: HotelQuery = {}): Promise<PlatformHotelPage> {
    const params = queryParams({ ...query, size: query.size ?? 10 });
    return (await client.get<PlatformHotelPage>(`/platform/hotels?${params}`)).data;
  },

  async allHotels(): Promise<PlatformHotelSummary[]> {
    const firstPage = await platformAdminApi.hotels({ page: 0, size: 100 });
    const pages = await Promise.all(
      Array.from({ length: Math.max(0, firstPage.totalPages - 1) }, (_, index) =>
        platformAdminApi.hotels({ page: index + 1, size: 100 }),
      ),
    );
    return [firstPage, ...pages].flatMap((page) => page.content);
  },

  async sendMessage(request: PlatformMessageSendRequest): Promise<PlatformMessageSendResponse> {
    return (await client.post<PlatformMessageSendResponse>("/platform/messages", request)).data;
  },

  async currentHotelMessages(hotelId: string): Promise<PlatformAdminHotelMessage[]> {
    return (await client.get<PlatformAdminHotelMessage[]>(`/platform/messages/hotels/${encodeURIComponent(hotelId)}`)).data;
  },

  async confirmHotelRenewal(hotelId: string): Promise<PlatformHotelRenewalConfirmation> {
    return (await client.post<PlatformHotelRenewalConfirmation>(`/platform/hotels/${encodeURIComponent(hotelId)}/renewal-confirmation`)).data;
  },

  async createHotel(request: CreateHotelRequest): Promise<CreateHotelResponse> {
    return (await client.post<CreateHotelResponse>("/platform/hotels", request)).data;
  },

  async hotelStatus(hotelId: string, active: boolean): Promise<PlatformHotelResponse> {
    return (await client.patch<PlatformHotelResponse>(`/platform/hotels/${encodeURIComponent(hotelId)}/status`, { active })).data;
  },

  async createHotelStaff(hotelId: string, request: CreateHotelStaffRequest): Promise<PlatformHotelStaffResponse> {
    return (await client.post<PlatformHotelStaffResponse>(`/platform/hotels/${encodeURIComponent(hotelId)}/users`, request)).data;
  },

  async groups(): Promise<PlatformHotelGroup[]> {
    return (await client.get<PlatformHotelGroup[]>("/platform/hotel-groups")).data;
  },

  async groupHotels(groupId: string): Promise<PlatformGroupHotel[]> {
    return (await client.get<PlatformGroupHotel[]>(`/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels`)).data;
  },

  async createGroup(name: string): Promise<PlatformHotelGroup> {
    return (await client.post<PlatformHotelGroup>("/platform/hotel-groups", { name })).data;
  },

  async updateGroupStatus(groupId: string, status: "ACTIVE" | "SUSPENDED"): Promise<PlatformHotelGroup> {
    return (await client.patch<PlatformHotelGroup>(`/platform/hotel-groups/${encodeURIComponent(groupId)}`, { status })).data;
  },

  async linkHotel(groupId: string, hotelId: string): Promise<PlatformGroupLinkResponse> {
    return (await client.post<PlatformGroupLinkResponse>(`/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels/${encodeURIComponent(hotelId)}`)).data;
  },

  async unlinkHotel(groupId: string, hotelId: string): Promise<void> {
    await client.delete(`/platform/hotel-groups/${encodeURIComponent(groupId)}/hotels/${encodeURIComponent(hotelId)}`);
  },

  async telemetry(): Promise<PlatformTelemetry> {
    return (await client.get<PlatformTelemetry>("/platform/telemetry")).data;
  },

  async retryOutbox(eventId: string): Promise<PlatformOutboxRetryResponse> {
    return (await client.post<PlatformOutboxRetryResponse>(`/platform/outbox/${encodeURIComponent(eventId)}/retry`)).data;
  },

  async audit(query: AuditQuery = {}): Promise<PlatformAuditPage> {
    const params = queryParams({
      page: query.page,
      size: query.size,
      hotelId: query.hotelId,
      action: query.action,
      entityType: query.entityType,
      from: query.from,
      to: query.to,
    });
    return (await client.get<PlatformAuditPage>(`/platform/audit-records?${params}`)).data;
  },

  async feedback(hotelId?: string): Promise<PlatformFeedbackSummary> {
    const params = queryParams({ hotelId });
    return (await client.get<PlatformFeedbackSummary>(`/reports/feedback?${params}`)).data;
  },

  async devices(): Promise<PlatformDevice[]> {
    return (await client.get<PlatformDevice[]>("/devices")).data;
  },
};

export function getPlatformApiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as { message?: string; detail?: string; error?: string } | undefined;
    return body?.message ?? body?.detail ?? body?.error ?? error.message ?? "Request failed. Please try again.";
  }
  return error instanceof Error ? error.message : "Request failed. Please try again.";
}

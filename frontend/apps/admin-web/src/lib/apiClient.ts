import axios, { AxiosHeaders, type AxiosRequestConfig } from "axios";
import {
  normalizeAdminRole,
  useAdminAuthStore,
} from "../stores/adminAuthStore";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api/v1",
  timeout: 12000,
});

let mockModeOverride: boolean | null = null;

export function setMockApiModeForTests(enabled: boolean | null): void {
  mockModeOverride = enabled;
}

export function isMockApiEnabled(): boolean {
  if (mockModeOverride !== null) {
    return mockModeOverride;
  }
  const flag = import.meta.env.VITE_ENABLE_MOCKS;
  if (flag === "true") return true;
  if (flag === "false") return false;
  return Boolean(import.meta.env.VITEST);
}

function setAuthHeader(config: AxiosRequestConfig, token: string): void {
  if (!config.headers) {
    config.headers = new AxiosHeaders();
  }
  if (typeof config.headers.set === "function") {
    config.headers.set("Authorization", `Bearer ${token}`);
  } else {
    config.headers.Authorization = `Bearer ${token}`;
  }
}

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function flushRefreshQueue(error: unknown, token: string | null = null): void {
  failedQueue.forEach((entry) => {
    if (error || !token) {
      entry.reject(error);
    } else {
      entry.resolve(token);
    }
  });
  failedQueue = [];
}

apiClient.interceptors.request.use((config) => {
  const requestId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `adm-${Date.now()}`;

  if (typeof config.headers.set === "function") {
    config.headers.set("X-Request-ID", requestId);
    config.headers.set("X-Correlation-ID", requestId);
  } else {
    config.headers["X-Request-ID"] = requestId;
    config.headers["X-Correlation-ID"] = requestId;
  }

  const { accessToken, hotelId } = useAdminAuthStore.getState();
  const url = config.url ?? "";
  const skipTenantHeader =
    url.includes("/platform/") ||
    url.includes("/property-admin/auth/") ||
    url.endsWith("/property-admin/hotels") ||
    url.includes("/property-admin/billing");
  if (hotelId && !skipTenantHeader) {
    if (typeof config.headers.set === "function") {
      config.headers.set("X-Tenant-ID", hotelId);
    } else {
      config.headers["X-Tenant-ID"] = hotelId;
    }
  }
  if (accessToken) {
    setAuthHeader(config, accessToken);
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) {
      return Promise.reject(error);
    }

    const status = error.response?.status;
    const originalRequest = error.config as
      | (AxiosRequestConfig & { _retry?: boolean })
      | undefined;
    const url = originalRequest?.url ?? "";
    const isAuthEndpoint =
      url.includes("/auth/login") ||
      url.includes("/auth/refresh") ||
      url.includes("/platform/auth/login") ||
      url.includes("/platform/auth/refresh") ||
      url.includes("/property-admin/auth/login") ||
      url.includes("/property-admin/auth/refresh");

    if (status === 401 && !isAuthEndpoint && originalRequest && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((nextToken) => {
          originalRequest._retry = true;
          setAuthHeader(originalRequest, nextToken);
          return apiClient(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const state = useAdminAuthStore.getState();
        if (!state.refreshToken) {
          throw new Error("Missing refresh token");
        }
        const normalizedRole = normalizeAdminRole(state.role);
        const refreshPath =
          normalizedRole === "PLATFORM_ADMIN"
            ? "/platform/auth/refresh"
            : normalizedRole === "PROPERTY_ADMIN"
              ? "/property-admin/auth/refresh"
              : "/auth/refresh";
        const baseURL = (apiClient.defaults.baseURL || "/api/v1").replace(
          /\/+$/,
          "",
        );
        const res = await axios.post<{
          accessToken: string;
          refreshToken?: string | null;
          username?: string;
          role?: string;
        }>(`${baseURL}${refreshPath}`, {
          refreshToken: state.refreshToken,
        });

        state.setAuth({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken ?? state.refreshToken,
          username: res.data.username ?? state.username,
          role: res.data.role ?? state.role,
        });

        flushRefreshQueue(null, res.data.accessToken);
        setAuthHeader(originalRequest, res.data.accessToken);
        return apiClient(originalRequest);
      } catch (refreshError) {
        flushRefreshQueue(refreshError, null);
        useAdminAuthStore.getState().clearAuth();
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

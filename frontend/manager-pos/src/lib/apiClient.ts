// src/lib/apiClient.ts
import axios, { AxiosHeaders, type AxiosRequestConfig } from "axios";
import { useAuthStore } from "./authStore";
import { isTauriRuntime } from "./bridge/bridgeClient";

export function resolvePosApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (typeof configured === "string" && configured.trim()) {
    return configured.trim();
  }
  if (
    typeof window !== "undefined" &&
    !isTauriRuntime() &&
    import.meta.env.MODE !== "test"
  ) {
    return "/api/v1";
  }
  return "http://localhost:8080/api/v1";
}

export const apiClient = axios.create({
  baseURL: resolvePosApiBaseUrl(),
  timeout: 10000,
});

// Helper to set authorization header across Axios versions and plain objects
const setAuthHeader = (config: AxiosRequestConfig, token: string) => {
  if (!config.headers) {
    config.headers = new AxiosHeaders();
  }
  if (typeof config.headers.set === "function") {
    config.headers.set("Authorization", `Bearer ${token}`);
  } else {
    config.headers.Authorization = `Bearer ${token}`;
  }
};

// --- REFRESH QUEUE LOGIC ---
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Request interceptor: inject tenant ID, Authorization token, and Tracing IDs
apiClient.interceptors.request.use((config) => {
  const requestId = crypto.randomUUID();
  if (typeof config.headers.set === "function") {
    config.headers.set("X-Request-ID", requestId);
    config.headers.set("X-Correlation-ID", requestId);
  } else {
    config.headers["X-Request-ID"] = requestId;
    config.headers["X-Correlation-ID"] = requestId;
  }

  const tenantId = localStorage.getItem("tenant_id");
  if (tenantId && tenantId !== "undefined") {
    if (typeof config.headers.set === "function") {
      config.headers.set("X-Tenant-ID", tenantId);
    } else {
      config.headers["X-Tenant-ID"] = tenantId;
    }
  }
  
  const token = localStorage.getItem("access_token");
  if (token) {
    setAuthHeader(config, token);
  }
  
  return config;
});

// Response interceptor: global error handling & silent refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const url: string = error.config?.url ?? "";
    const originalRequest = error.config;

    // Do NOT retry or refresh on auth endpoints (login/refresh)
    const isAuthCall = url.includes("/auth/login") || url.includes("/auth/refresh");

    if (status === 401 && !isAuthCall && originalRequest && !originalRequest._retry) {
      
      // If we are already refreshing, queue this request
      if (isRefreshing) {
        return new Promise(function (resolve, reject) {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest._retry = true;
            setAuthHeader(originalRequest, token as string);
            return apiClient(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = localStorage.getItem("refresh_token");
        if (!refreshToken) {
          throw new Error("No refresh token available");
        }

        const response = await axios.post(
          `${apiClient.defaults.baseURL}/auth/refresh`,
          { refreshToken }
        );

        const newToken = response.data.accessToken;
        const newRefreshToken = response.data.refreshToken;
        
        // Update LocalStorage
        localStorage.setItem("access_token", newToken);
        if (newRefreshToken) {
          localStorage.setItem("refresh_token", newRefreshToken);
        }

        // Also sync Zustand authStore if valid JWT
        try {
          useAuthStore.getState().setAuth(newToken, newRefreshToken);
        } catch {
          // ignore in tests or detached environments
        }
        
        // Update global and original request headers
        if (apiClient.defaults.headers.common) {
          apiClient.defaults.headers.common.Authorization = `Bearer ${newToken}`;
        }
        setAuthHeader(originalRequest, newToken);

        // Resume queued requests
        processQueue(null, newToken);
        
        // Retry the original request
        return apiClient(originalRequest);

      } catch (refreshError) {
        // If refresh fails, clear auth and notify session expiration
        processQueue(refreshError, null);
        try {
          useAuthStore.getState().clearAuth();
        } catch {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          localStorage.removeItem("tenant_id");
        }
        if (typeof window !== "undefined" && window.location.pathname !== "/login") {
          window.dispatchEvent(new CustomEvent("urqr:session-expired"));
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // If it's a 401 but not a refreshable request, handle it
    if (status === 401 && !isAuthCall) {
      try {
        useAuthStore.getState().clearAuth();
      } catch {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("tenant_id");
      }
      if (typeof window !== "undefined" && window.location.pathname !== "/login") {
        window.dispatchEvent(new CustomEvent("urqr:session-expired"));
      }
    }

    return Promise.reject(error);
  }
);
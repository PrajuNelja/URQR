import axios, { type InternalAxiosRequestConfig } from "axios";

const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();
export const API_BASE_URL = configuredBase || "/api/v1";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
});

function setAuthorization(config: InternalAxiosRequestConfig, token: string) {
  config.headers.set("Authorization", "Bearer " + token);
}

apiClient.interceptors.request.use((config) => {
  const accessToken = localStorage.getItem("access_token");
  const hotelId = localStorage.getItem("tenant_id");
  if (accessToken) setAuthorization(config, accessToken);
  if (hotelId && hotelId !== "undefined") {
    config.headers.set("X-Tenant-ID", hotelId);
  }
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    const requestId = crypto.randomUUID();
    config.headers.set("X-Request-ID", requestId);
    config.headers.set("X-Correlation-ID", requestId);
  }
  return config;
});

let refreshInFlight: Promise<string | null> | null = null;

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) return Promise.reject(error);
    const request = error.config as
      | (InternalAxiosRequestConfig & { _kdsRetried?: boolean })
      | undefined;
    const isAuthRequest = request?.url?.includes("/auth/");
    if (error.response?.status !== 401 || !request || request._kdsRetried || isAuthRequest) {
      return Promise.reject(error);
    }
    const refreshToken = localStorage.getItem("refresh_token");
    if (!refreshToken) return Promise.reject(error);

    request._kdsRetried = true;
    if (!refreshInFlight) {
      refreshInFlight = axios
        .post(API_BASE_URL + "/auth/refresh", { refreshToken }, { timeout: 15_000 })
        .then((response) => {
          const nextAccessToken = response.data?.accessToken;
          const nextRefreshToken = response.data?.refreshToken;
          if (typeof nextAccessToken !== "string" || !nextAccessToken) return null;
          localStorage.setItem("access_token", nextAccessToken);
          if (typeof nextRefreshToken === "string" && nextRefreshToken) {
            localStorage.setItem("refresh_token", nextRefreshToken);
          }
          return nextAccessToken;
        })
        .catch(() => null)
        .finally(() => {
          refreshInFlight = null;
        });
    }
    const refreshedToken = await refreshInFlight;
    if (!refreshedToken) {
      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      localStorage.removeItem("tenant_id");
      localStorage.removeItem("urqr-kds-user");
      window.dispatchEvent(new CustomEvent("urqr:kds-session-expired"));
      return Promise.reject(error);
    }
    setAuthorization(request, refreshedToken);
    return apiClient(request);
  },
);

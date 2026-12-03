import { apiClient } from "../apiClient";
import { useAuthStore } from "../authStore";

/** Matches backend `RealtimeTokenController.RealtimeTokenResponse`. */
export interface RealtimeTokenResponse {
  connectionToken: string;
  subscriptionToken: string;
  channel: string;
  catalogSubscriptionToken: string;
  catalogChannel: string;
  expiresAt: string;
}

const REFRESH_BUFFER_MS = 30_000;

let cachedToken: RealtimeTokenResponse | null = null;
let cachedForAccessToken: string | null = null;
let inFlightRequest: Promise<RealtimeTokenResponse> | null = null;

function isTokenFresh(token: RealtimeTokenResponse): boolean {
  const expiresAtMs = Date.parse(token.expiresAt);
  if (Number.isNaN(expiresAtMs)) return false;
  return expiresAtMs - Date.now() > REFRESH_BUFFER_MS;
}

export function clearRealtimeTokenCache(): void {
  cachedToken = null;
  cachedForAccessToken = null;
  inFlightRequest = null;
}

/**
 * Fetches Centrifugo connection and hotel-scoped channel subscription tokens
 * from `GET /api/v1/realtime/token`, caching until 30s before `expiresAt` (300s default TTL).
 */
export async function fetchRealtimeToken(forceRefresh = false): Promise<RealtimeTokenResponse> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) {
    clearRealtimeTokenCache();
    throw new Error("Cannot fetch realtime token without an active session");
  }

  if (
    !forceRefresh &&
    cachedToken &&
    cachedForAccessToken === accessToken &&
    isTokenFresh(cachedToken)
  ) {
    return cachedToken;
  }

  if (!forceRefresh && inFlightRequest && cachedForAccessToken === accessToken) {
    return inFlightRequest;
  }

  cachedForAccessToken = accessToken;
  inFlightRequest = apiClient
    .get<RealtimeTokenResponse>("/realtime/token")
    .then((response) => {
      cachedToken = response.data;
      return response.data;
    })
    .finally(() => {
      inFlightRequest = null;
    });

  return inFlightRequest;
}

export async function fetchRealtimeConnectionToken(): Promise<string> {
  try {
    const pair = await fetchRealtimeToken();
    return pair.connectionToken;
  } catch {
    return "";
  }
}

export async function fetchOrdersSubscriptionToken(): Promise<string> {
  try {
    const pair = await fetchRealtimeToken();
    return pair.subscriptionToken;
  } catch {
    return "";
  }
}

export async function fetchCatalogSubscriptionToken(): Promise<string> {
  try {
    const pair = await fetchRealtimeToken();
    return pair.catalogSubscriptionToken;
  } catch {
    return "";
  }
}

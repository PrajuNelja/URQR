import axios from "axios";
import { Centrifuge } from "centrifuge";
import { apiClient } from "../apiClient";
import { useAuthStore } from "../authStore";

export interface ChairSubscriptionToken {
  chairCode: string;
  subscriptionToken: string;
  channel: string;
}

/** Matches backend `RealtimeTokenController.RealtimeTokenResponse`. */
export interface RealtimeTokenResponse {
  connectionToken: string;
  subscriptionToken: string | null;
  channel: string | null;
  catalogSubscriptionToken: string | null;
  catalogChannel: string | null;
  kitchenSubscriptionToken?: string | null;
  kitchenChannel?: string | null;
  chairSubscriptions?: ChairSubscriptionToken[];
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

export function getCachedRealtimeTokenExpiresAt(): number | null {
  if (!cachedToken) return null;
  const expiresAtMs = Date.parse(cachedToken.expiresAt);
  return Number.isNaN(expiresAtMs) ? null : expiresAtMs;
}

function toRealtimeTokenError(error: unknown): Error {
  if (error instanceof Centrifuge.UnauthorizedError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401 || status === 403) {
      return new Centrifuge.UnauthorizedError(`Realtime token rejected (${status})`);
    }
  }
  return error instanceof Error ? error : new Error("Failed to fetch realtime token");
}

/**
 * Fetches Centrifugo connection and hotel-scoped channel subscription tokens
 * from `GET /api/v1/realtime/token`, caching until 30s before `expiresAt` (300s default TTL).
 */
export async function fetchRealtimeToken(forceRefresh = false): Promise<RealtimeTokenResponse> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) {
    clearRealtimeTokenCache();
    throw new Centrifuge.UnauthorizedError("Cannot fetch realtime token without an active session");
  }

  if (forceRefresh) {
    cachedToken = null;
    inFlightRequest = null;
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
  const request = apiClient
    .get<RealtimeTokenResponse>("/realtime/token")
    .then((response) => {
      cachedToken = response.data;
      return response.data;
    })
    .catch((error: unknown) => {
      if (cachedForAccessToken === accessToken) {
        cachedToken = null;
      }
      throw toRealtimeTokenError(error);
    })
    .finally(() => {
      if (inFlightRequest === request) {
        inFlightRequest = null;
      }
    });

  inFlightRequest = request;
  return request;
}

export async function fetchRealtimeConnectionToken(forceRefresh = false): Promise<string> {
  const pair = await fetchRealtimeToken(forceRefresh);
  return pair.connectionToken;
}

export async function fetchOrdersSubscriptionToken(forceRefresh = false): Promise<string> {
  const pair = await fetchRealtimeToken(forceRefresh);
  return pair.subscriptionToken ?? "";
}

export async function fetchCatalogSubscriptionToken(forceRefresh = false): Promise<string> {
  const pair = await fetchRealtimeToken(forceRefresh);
  return pair.catalogSubscriptionToken ?? "";
}

export async function fetchChairSubscriptions(
  forceRefresh = false,
): Promise<ChairSubscriptionToken[]> {
  const pair = await fetchRealtimeToken(forceRefresh);
  return pair.chairSubscriptions ?? [];
}

export async function fetchChairSubscriptionToken(
  channel: string,
  forceRefresh = false,
): Promise<string> {
  const subs = await fetchChairSubscriptions(forceRefresh);
  return subs.find((entry) => entry.channel === channel)?.subscriptionToken ?? "";
}

export async function fetchKitchenSubscriptionToken(forceRefresh = false): Promise<string> {
  const pair = await fetchRealtimeToken(forceRefresh);
  return pair.kitchenSubscriptionToken ?? "";
}

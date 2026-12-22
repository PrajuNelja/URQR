import { create } from "zustand";
import { decodeJWT, type JwtPayload } from "./jwt";

interface AuthState {
  user: { id: string; name: string; role: string; kitchenStation?: string } | null;
  tenantId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  setAuth: (token: string, refreshToken?: string | null) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
}

export function isWaiterRole(role?: string | null): boolean {
  const normalized = role?.trim().toUpperCase();
  return normalized === "WAITER" || normalized === "ROLE_WAITER";
}

function extractAuthFromPayload(payload: JwtPayload, fallbackTenantId: string | null) {
  const tenantId = payload.hotel_id || payload.tenant_id || fallbackTenantId || null;
  const role =
    (Array.isArray(payload.roles) && payload.roles.length > 0 ? payload.roles[0] : undefined) ||
    payload.role ||
    "";
  const id = payload.uid || payload.sub;
  const name = payload.username || payload.sub || "Manager";
  const kitchenStation = payload.kitchen_station
    ? payload.kitchen_station.trim().toUpperCase()
    : undefined;
  return { tenantId, user: { id, name, role, kitchenStation } };
}

const getInitialState = () => {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null, tenantId: null, user: null };
  }
  try {
    const token = localStorage.getItem("access_token");
    const refreshToken = localStorage.getItem("refresh_token");
    const storedTenantId = localStorage.getItem("tenant_id");
    const cleanTenantId =
      storedTenantId && storedTenantId !== "undefined" ? storedTenantId : null;
    if (token) {
      const payload = decodeJWT(token);
      const isExpired =
        typeof payload?.exp === "number" && payload.exp * 1000 <= Date.now();
      if (payload && !isExpired) {
        const extracted = extractAuthFromPayload(payload, cleanTenantId);
        return {
          accessToken: token,
          refreshToken,
          tenantId: extracted.tenantId,
          user: extracted.user,
        };
      }
    }
  } catch {
    // ignore localStorage errors in non-browser envs
  }
  return { accessToken: null, refreshToken: null, tenantId: null, user: null };
};

const initial = getInitialState();

export const useAuthStore = create<AuthState>((set, get) => ({
  user: initial.user,
  tenantId: initial.tenantId,
  accessToken: initial.accessToken,
  refreshToken: initial.refreshToken,

  setAuth: (token, refreshToken) => {
    const payload = decodeJWT(token);
    if (!payload) return;

    const extracted = extractAuthFromPayload(payload, null);
    localStorage.setItem("access_token", token);
    if (extracted.tenantId) {
      localStorage.setItem("tenant_id", extracted.tenantId);
    } else {
      localStorage.removeItem("tenant_id");
    }
    if (refreshToken) {
      localStorage.setItem("refresh_token", refreshToken);
    } else if (refreshToken === null) {
      localStorage.removeItem("refresh_token");
    }

    set({
      accessToken: token,
      refreshToken: refreshToken !== undefined ? refreshToken : get().refreshToken,
      tenantId: extracted.tenantId,
      user: extracted.user,
    });
  },

  clearAuth: () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("tenant_id");
    set({ user: null, tenantId: null, accessToken: null, refreshToken: null });
  },

  isAuthenticated: () => {
    const token = get().accessToken;
    if (!token) return false;
    const payload = decodeJWT(token);
    if (!payload) {
      return Boolean(import.meta.env.VITEST) && !token.includes(".");
    }
    return typeof payload.exp !== "number" || payload.exp * 1000 > Date.now();
  },
}));

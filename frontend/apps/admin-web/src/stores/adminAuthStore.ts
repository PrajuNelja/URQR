import { create } from "zustand";
import { clearTenantScopedQueries } from "../lib/queryClient";

export const ADMIN_AUTH_STORAGE_KEY = "urqr:admin:auth";

export interface AdminAuthSession {
  accessToken: string | null;
  refreshToken: string | null;
  username: string | null;
  role: string | null;
  userId: string | null;
  hotelId: string | null;
  hotelGroupId: string | null;
  activeHotelName: string | null;
}

interface AdminAuthState extends AdminAuthSession {
  globalSearch: string;
  setGlobalSearch: (search: string) => void;
  setAuth: (payload: {
    accessToken: string;
    refreshToken?: string | null;
    username?: string | null;
    role?: string | null;
    userId?: string | null;
    hotelId?: string | null;
    hotelGroupId?: string | null;
    activeHotelName?: string | null;
  }) => void;
  setActiveHotel: (hotelId: string, name?: string | null) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
  isPlatformAdmin: () => boolean;
  isPropertyAdmin: () => boolean;
  isManager: () => boolean;
}

const EMPTY_SESSION: AdminAuthSession = {
  accessToken: null,
  refreshToken: null,
  username: null,
  role: null,
  userId: null,
  hotelId: null,
  hotelGroupId: null,
  activeHotelName: null,
};

export function normalizeAdminRole(role?: string | null): string {
  if (!role) return "";
  return role.trim().toUpperCase().replace(/^ROLE_/, "");
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const json = atob(padded);
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isTokenExpired(token: string): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== "number") {
    return false;
  }
  return Date.now() >= payload.exp * 1000;
}

function readPersistedSession(): AdminAuthSession {
  if (typeof window === "undefined") {
    return EMPTY_SESSION;
  }
  try {
    const raw = window.localStorage.getItem(ADMIN_AUTH_STORAGE_KEY);
    if (!raw) return EMPTY_SESSION;
    const parsed = JSON.parse(raw) as Partial<AdminAuthSession>;
    if (!parsed.accessToken || isTokenExpired(parsed.accessToken)) {
      window.localStorage.removeItem(ADMIN_AUTH_STORAGE_KEY);
      return EMPTY_SESSION;
    }
    return {
      accessToken: parsed.accessToken ?? null,
      refreshToken: parsed.refreshToken ?? null,
      username: parsed.username ?? null,
      role: parsed.role ?? null,
      userId: parsed.userId ?? null,
      hotelId: parsed.hotelId ?? null,
      hotelGroupId: parsed.hotelGroupId ?? null,
      activeHotelName: parsed.activeHotelName ?? null,
    };
  } catch {
    return EMPTY_SESSION;
  }
}

function persistSession(session: AdminAuthSession): void {
  if (typeof window === "undefined") return;
  try {
    if (!session.accessToken) {
      window.localStorage.removeItem(ADMIN_AUTH_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ADMIN_AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export const useAdminAuthStore = create<AdminAuthState>((set, get) => ({
  ...readPersistedSession(),
  globalSearch: "",
  setGlobalSearch: (globalSearch) => set({ globalSearch }),

  setAuth: (payload) => {
    const claims = decodeJwtPayload(payload.accessToken);
    const claimRole =
      typeof claims?.role === "string"
        ? claims.role
        : typeof claims?.principal_type === "string"
          ? claims.principal_type
          : null;
    const claimHotelId =
      typeof claims?.hotel_id === "string"
        ? claims.hotel_id
        : typeof claims?.tenant_id === "string"
          ? claims.tenant_id
          : null;
    const claimSub = typeof claims?.sub === "string" ? claims.sub : null;
    const claimUid = typeof claims?.uid === "string" ? claims.uid : null;
    const claimGroupId =
      typeof claims?.hotel_group_id === "string" ? claims.hotel_group_id : null;

    const current = get();
    const resolvedRole = normalizeAdminRole(
      payload.role ?? claimRole ?? current.role,
    );
    const resolvedHotelId =
      payload.hotelId !== undefined
        ? payload.hotelId
        : (claimHotelId ?? current.hotelId ?? null);

    const nextSession: AdminAuthSession = {
      accessToken: payload.accessToken,
      refreshToken:
        payload.refreshToken !== undefined
          ? payload.refreshToken
          : current.refreshToken,
      username: payload.username ?? claimSub ?? current.username,
      role: resolvedRole || null,
      userId: payload.userId ?? claimUid ?? current.userId,
      hotelId: resolvedHotelId,
      hotelGroupId:
        payload.hotelGroupId !== undefined
          ? payload.hotelGroupId
          : (claimGroupId ?? current.hotelGroupId),
      activeHotelName:
        payload.activeHotelName !== undefined
          ? payload.activeHotelName
          : current.activeHotelName,
    };

    persistSession(nextSession);
    set(nextSession);
  },

  setActiveHotel: (hotelId, name) => {
    const current = get();
    const switched = hotelId !== current.hotelId;
    const nextSession: AdminAuthSession = {
      accessToken: current.accessToken,
      refreshToken: current.refreshToken,
      username: current.username,
      role: current.role,
      userId: current.userId,
      hotelId,
      hotelGroupId: current.hotelGroupId,
      activeHotelName: name !== undefined ? name : current.activeHotelName,
    };
    persistSession(nextSession);
    if (switched) {
      clearTenantScopedQueries();
    }
    set({ hotelId, activeHotelName: nextSession.activeHotelName });
  },

  clearAuth: () => {
    persistSession(EMPTY_SESSION);
    set({ ...EMPTY_SESSION, globalSearch: "" });
  },

  isAuthenticated: () => {
    const { accessToken } = get();
    if (!accessToken) return false;
    if (isTokenExpired(accessToken)) {
      get().clearAuth();
      return false;
    }
    return true;
  },

  isPlatformAdmin: () => {
    const { role, accessToken } = get();
    if (!accessToken) return false;
    return normalizeAdminRole(role) === "PLATFORM_ADMIN";
  },

  isPropertyAdmin: () => {
    const { role, accessToken } = get();
    if (!accessToken) return false;
    return normalizeAdminRole(role) === "PROPERTY_ADMIN";
  },

  isManager: () => {
    const { role, accessToken } = get();
    if (!accessToken) return false;
    return normalizeAdminRole(role) === "MANAGER";
  },
}));

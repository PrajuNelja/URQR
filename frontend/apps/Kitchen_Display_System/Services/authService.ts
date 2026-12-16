import { apiClient } from "./apiClient";
import type { KitchenSession, LoginResponse } from "../Types/auth";
import { KITCHEN_SESSION_STORAGE_KEY } from "../Config/kitchenConfig";

const ALLOWED_ROLES = new Set(["COOK", "MANAGER", "WAITER"]);

function toSession(response: LoginResponse): KitchenSession {
  const role = response.role?.replace(/^ROLE_/, "").toUpperCase();
  if (!role || !ALLOWED_ROLES.has(role)) {
    throw new Error("This account does not have access to the kitchen display.");
  }
  return {
    userId: response.userId,
    hotelId: response.hotelId,
    username: response.username,
    role,
    hotelName: response.branding?.hotelName || response.branding?.brand || "Kitchen",
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
  };
}

export function restoreSession(): KitchenSession | null {
  const raw = localStorage.getItem(KITCHEN_SESSION_STORAGE_KEY);
  const accessToken = localStorage.getItem("access_token");
  if (!raw || !accessToken) return null;
  try {
    const parsed = JSON.parse(raw) as Omit<KitchenSession, "accessToken" | "refreshToken">;
    const role = parsed.role?.replace(/^ROLE_/, "").toUpperCase();
    if (!parsed.userId || !parsed.hotelId || !parsed.username || !role || !ALLOWED_ROLES.has(role)) {
      return null;
    }
    return {
      ...parsed,
      role,
      accessToken,
      refreshToken: localStorage.getItem("refresh_token"),
    };
  } catch {
    return null;
  }
}

export async function login(username: string, password: string): Promise<KitchenSession> {
  const response = await apiClient.post<LoginResponse>("/auth/login", { username, password });
  const session = toSession(response.data);
  localStorage.setItem("access_token", session.accessToken);
  if (session.refreshToken) localStorage.setItem("refresh_token", session.refreshToken);
  else localStorage.removeItem("refresh_token");
  localStorage.setItem("tenant_id", session.hotelId);
  localStorage.setItem(
    KITCHEN_SESSION_STORAGE_KEY,
    JSON.stringify({
      userId: session.userId,
      hotelId: session.hotelId,
      username: session.username,
      role: session.role,
      hotelName: session.hotelName,
    }),
  );
  return session;
}

export async function logout(): Promise<void> {
  const refreshToken = localStorage.getItem("refresh_token");
  try {
    await apiClient.post("/auth/logout", refreshToken ? { refreshToken } : undefined);
  } finally {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("tenant_id");
    localStorage.removeItem(KITCHEN_SESSION_STORAGE_KEY);
  }
}

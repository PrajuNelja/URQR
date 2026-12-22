import { useCallback, useEffect, useState } from "react";
import type { KitchenSession } from "../Types/auth";
import * as authService from "../Services/authService";

export function useKitchenSession() {
  // Restore the signed-in cook after a page refresh without storing credentials.
  const [session, setSession] = useState<KitchenSession | null>(() =>
    authService.restoreSession(),
  );
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState("");

  const signIn = useCallback(async (username: string, password: string) => {
    setIsSigningIn(true);
    setLoginError("");
    try {
      const nextSession = await authService.login(username, password);
      setSession(nextSession);
      return nextSession;
    } catch (error) {
      const message =
        typeof error === "object" && error !== null && "response" in error
          ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ??
            "Sign-in failed. Check your username and password.")
          : error instanceof Error
            ? error.message
            : "Sign-in failed. Try again.";
      setLoginError(message);
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // Clear the local kitchen session even when the service is offline.
    } finally {
      setSession(null);
    }
  }, []);

  useEffect(() => {
    const expireSession = () => setSession(null);
    window.addEventListener("urqr:kds-session-expired", expireSession);
    return () => window.removeEventListener("urqr:kds-session-expired", expireSession);
  }, []);

  return { session, signIn, signOut, isSigningIn, loginError };
}

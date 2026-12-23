import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import axios from "axios";
import { Lock, ShieldCheck } from "lucide-react";
import { LoginRequestSchema } from "@urqr/types";
import { ADMIN_COPY } from "../lib/adminCopy";
import {
  loginPlatformAdmin,
  loginPropertyAdmin,
} from "../lib/adminApi";
import { useAdminAuthStore } from "../stores/adminAuthStore";

type LoginMode = "PLATFORM_ADMIN" | "PROPERTY_ADMIN";

export function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAdminAuthStore((s) => s.setAuth);

  const [mode, setMode] = useState<LoginMode>("PLATFORM_ADMIN");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsed = LoginRequestSchema.safeParse({ username, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || ADMIN_COPY.login.enterCredentials);
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "PROPERTY_ADMIN") {
        const response = await loginPropertyAdmin(parsed.data);
        const firstHotel = response.hotels[0] ?? null;
        setAuth({
          accessToken: response.accessToken,
          refreshToken: response.refreshToken ?? null,
          username: response.username ?? parsed.data.username,
          role: response.role ?? "PROPERTY_ADMIN",
          userId: response.userId,
          hotelId: firstHotel?.hotelId ?? null,
          hotelGroupId: response.hotelGroupId,
          activeHotelName: firstHotel?.name ?? null,
        });
        await navigate({ to: "/admin-web/config", replace: true });
        return;
      }

      const response = await loginPlatformAdmin(parsed.data);

      setAuth({
        accessToken: response.accessToken,
        refreshToken: response.refreshToken ?? null,
        username: response.username ?? parsed.data.username,
        role: response.role ?? "PLATFORM_ADMIN",
        userId: response.userId ?? null,
        hotelId: response.hotelId ?? null,
        hotelGroupId: null,
        activeHotelName: null,
      });

      await navigate({
        to: "/platform",
        replace: true,
      });
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)
          ?.message;
        setError(msg || ADMIN_COPY.login.invalidCredentials);
      } else {
        setError(err instanceof Error ? err.message : "Sign in failed.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      data-testid="admin-login-page"
      className="min-h-screen flex items-center justify-center bg-[var(--urqr-bg)] px-4 py-8"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-[var(--urqr-primary)] text-white flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--urqr-text)]">
              URQR Master Admin
            </h1>
            <p className="text-xs text-[var(--urqr-text-secondary)]">
              {ADMIN_COPY.login.title}
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={ADMIN_COPY.login.signInModeAria}
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--urqr-surface-alt)] p-1 border border-[var(--urqr-border)] mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "PLATFORM_ADMIN"}
            data-testid="login-mode-platform"
            onClick={() => {
              setMode("PLATFORM_ADMIN");
              setError(null);
            }}
            className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              mode === "PLATFORM_ADMIN"
                ? "bg-[var(--urqr-primary)] text-white shadow-xs"
                : "text-[var(--urqr-text-secondary)] hover:text-[var(--urqr-text)]"
            }`}
          >
            {ADMIN_COPY.login.platformAdmin}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "PROPERTY_ADMIN"}
            data-testid="login-mode-property-admin"
            onClick={() => {
              setMode("PROPERTY_ADMIN");
              setError(null);
            }}
            className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              mode === "PROPERTY_ADMIN"
                ? "bg-[var(--urqr-primary)] text-white shadow-xs"
                : "text-[var(--urqr-text-secondary)] hover:text-[var(--urqr-text)]"
            }`}
          >
            {ADMIN_COPY.login.propertyOwner}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="admin-username"
              className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
            >
              {mode === "PLATFORM_ADMIN"
                ? "Operator Username"
                : "Owner Username"}
            </label>
            <input
              id="admin-username"
              data-testid="login-username-input"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={
                mode === "PLATFORM_ADMIN"
                  ? ADMIN_COPY.login.operatorPlaceholder
                  : ADMIN_COPY.login.ownerPlaceholder
              }
              className="h-11 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm text-[var(--urqr-text)] focus:border-[var(--urqr-primary)] focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="admin-password"
              className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
            >
              Password
            </label>
            <input
              id="admin-password"
              data-testid="login-password-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={ADMIN_COPY.login.passwordPlaceholder}
              className="h-11 rounded-lg border border-[var(--urqr-border-strong)] bg-white px-3 text-sm text-[var(--urqr-text)] focus:border-[var(--urqr-primary)] focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              data-testid="login-error-banner"
              className="rounded-lg border border-[var(--urqr-error)]/30 bg-[var(--urqr-error-bg)] px-3 py-2 text-xs font-semibold text-[var(--urqr-error)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            data-testid="login-submit-btn"
            disabled={isSubmitting}
            className="h-11 rounded-lg bg-[var(--urqr-primary)] hover:bg-[var(--urqr-primary-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
          >
            <Lock className="w-4 h-4" aria-hidden="true" />
            <span>{isSubmitting ? "Signing In..." : "Sign In"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

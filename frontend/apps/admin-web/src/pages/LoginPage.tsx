import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import axios from "axios";
import { Lock, ShieldCheck } from "lucide-react";
import { LoginRequestSchema } from "@urqr/types";
import { loginPlatformAdmin, loginPropertyManager } from "../lib/adminApi";
import { useAdminAuthStore } from "../stores/adminAuthStore";

type LoginMode = "PLATFORM_ADMIN" | "MANAGER";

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
      setError(parsed.error.issues[0]?.message || "Enter valid credentials.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response =
        mode === "PLATFORM_ADMIN"
          ? await loginPlatformAdmin(parsed.data)
          : await loginPropertyManager(parsed.data);

      setAuth({
        accessToken: response.accessToken,
        refreshToken: response.refreshToken ?? null,
        username: response.username ?? parsed.data.username,
        role: response.role ?? mode,
        userId: response.userId ?? null,
        hotelId: response.hotelId ?? null,
        activeHotelName: null,
      });

      const isPlatform = useAdminAuthStore.getState().isPlatformAdmin();
      await navigate({
        to: isPlatform ? "/platform" : "/config",
        replace: true,
      });
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)
          ?.message;
        setError(msg || "Invalid username or password.");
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
              5-Layer Platform &amp; Property Governance
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Admin sign-in mode"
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
            Platform Admin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "MANAGER"}
            data-testid="login-mode-manager"
            onClick={() => {
              setMode("MANAGER");
              setError(null);
            }}
            className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              mode === "MANAGER"
                ? "bg-[var(--urqr-primary)] text-white shadow-xs"
                : "text-[var(--urqr-text-secondary)] hover:text-[var(--urqr-text)]"
            }`}
          >
            Property Manager
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="admin-username"
              className="text-xs font-semibold text-[var(--urqr-text-secondary)]"
            >
              {mode === "PLATFORM_ADMIN" ? "Operator Username" : "Manager Email"}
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
                  ? "platform-admin@neljatech.in"
                  : "manager@grandhorizon.in"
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
              placeholder="Enter password"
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

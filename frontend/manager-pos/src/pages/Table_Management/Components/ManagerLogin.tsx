import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Sparkles, Eye, EyeOff, Clock, Sun, Moon } from "lucide-react";

import { Button } from "../../../components/Buttons/Button";
import { InputField } from "../../../components/InputField/InputField";
import { Notification } from "../../../components/Notification/Notification";
import { Alert } from "../../../components/Notification/Alert";
import { SessionTimeoutModal } from "../../../components/PopupModal/SessionTimeoutModal";

import { DEFAULT_LOGIN_BRANDING, getLoginCopy, isKitchenHost, isWaiterHost } from "../Config/Login.config";
import { useManagerLogin } from "../Hooks/useManagerLogin";
import { useNetworkStatus } from "../Hooks/useNetworkStatus";
import { PwaInstallPrompt } from "../../../components/PWA/PwaInstallPrompt";
import { useAuthStore } from "../../../lib/authStore";

const DEFAULT_DOCUMENT_TITLE = "URQR POS — Multi-Tenant Hospitality Platform";
const WAITER_DOCUMENT_TITLE = "URQR Waiter — Floor & Table Service";
const KITCHEN_DOCUMENT_TITLE = "URQR Kitchen — Kitchen Display System";

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const formatToday = () => {
  const now = new Date();
  const weekday = now.toLocaleDateString("en-IN", { weekday: "short" });
  const day = String(now.getDate()).padStart(2, "0");
  const month = now.toLocaleDateString("en-IN", { month: "short" });
  return `${weekday}, ${day} ${month} ${now.getFullYear()}`;
};

const ManagerLogin = () => {
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const userRole = useAuthStore((state) => state.user?.role);
  const { form, branding, feedback, isSubmitting, onSubmit, dismissFeedback, setFeedback } =
    useManagerLogin();

  useEffect(() => {
    const normalizedRole = userRole?.trim().toUpperCase();
    const isCook = normalizedRole === "COOK" || normalizedRole === "ROLE_COOK";
    if (!isSubmitting && accessToken && isCook) {
      void navigate({ to: "/kitchen", replace: true });
    }
  }, [accessToken, isSubmitting, navigate, userRole]);
  const highlights =
    branding.highlights.length > 0 ? branding.highlights.slice(0, 3) : DEFAULT_LOGIN_BRANDING.highlights;

  const isTestMode = import.meta.env.MODE === "test";
  const shouldAnimateLetters = Boolean(branding.matched) && !isTestMode && !prefersReducedMotion();
  const brandingKey = `${branding.hotelId ?? "default"}::${branding.brand}::${branding.headline}::${branding.description}`;
  const totalChars = branding.brand.length + branding.headline.length + branding.description.length;

  const [revealState, setRevealState] = useState<{ key: string; count: number }>({
    key: brandingKey,
    count: totalChars,
  });

  const loginCopy = getLoginCopy();
  const isWaiterPortal = isWaiterHost();
  const isKitchenPortal = isKitchenHost();
  const portalLabel = isWaiterPortal
    ? "URQR Waiter"
    : isKitchenPortal
      ? "URQR Kitchen"
      : "URQR POS";
  const defaultTitle = isWaiterPortal
    ? WAITER_DOCUMENT_TITLE
    : isKitchenPortal
      ? KITCHEN_DOCUMENT_TITLE
      : DEFAULT_DOCUMENT_TITLE;

  useEffect(() => {
    document.title = branding.matched
      ? `${branding.brand} — ${portalLabel}`
      : defaultTitle;
    return () => {
      document.title = defaultTitle;
    };
  }, [branding.matched, branding.brand, defaultTitle, portalLabel]);

  useEffect(() => {
    if (!shouldAnimateLetters) {
      return;
    }
    let current = 0;
    const timer = window.setInterval(() => {
      current += 2;
      setRevealState({ key: brandingKey, count: Math.min(current, totalChars) });
      if (current >= totalChars) {
        window.clearInterval(timer);
      }
    }, 18);
    return () => window.clearInterval(timer);
  }, [brandingKey, shouldAnimateLetters, totalChars]);

  const visibleCount = !shouldAnimateLetters
    ? totalChars
    : revealState.key === brandingKey
      ? revealState.count
      : 0;

  const visibleBrand = branding.brand.slice(0, Math.min(visibleCount, branding.brand.length));
  const headlineOffset = Math.max(0, visibleCount - branding.brand.length);
  const visibleHeadline = branding.headline.slice(0, Math.min(headlineOffset, branding.headline.length));
  const descriptionOffset = Math.max(0, headlineOffset - branding.headline.length);
  const visibleDescription = branding.description.slice(
    0,
    Math.min(descriptionOffset, branding.description.length)
  );
  const isTypingActive = shouldAnimateLetters && visibleCount < totalChars;
  const { errors } = form.formState;
  const isOnline = useNetworkStatus(false);

  const [showPassword, setShowPassword] = useState(false);
  const [today, setToday] = useState(formatToday());
  const [isTimeoutOpen, setIsTimeoutOpen] = useState(false);

  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  );

  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setToday(formatToday()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.add("light");
      root.classList.remove("dark");
    }
  }, [isDark]);

  // 2. Add Handlers for the Modal buttons
  const handleExtendSession = () => {
    setIsTimeoutOpen(false);
    setFeedback({
      isOpen: true,
      type: "success",
      message: "Session Extended. Fresh JWT RS256 token issued.",
    });
  };

  const handleLogout = () => {
    setIsTimeoutOpen(false);
    setFeedback({
      isOpen: true,
      type: "info",
      message: "Logged Out. Returned to Screen 1 Manager Login.",
    });
  };

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-bg font-sans transition-colors duration-200">
      <Notification
        isOpen={feedback.isOpen && feedback.type !== "error"}
        type={feedback.type}
        message={feedback.message}
        onClose={dismissFeedback}
      />

      {/* HEADER */}
      <header className="sticky top-0 z-30 h-[72px] shrink-0 border-b border-border bg-surface">
        <div className="mx-auto flex h-full max-w-[1920px] items-center justify-between gap-4 px-6 sm:px-10 lg:px-16">
          
          {/* LOGO & BRAND */}
          <div className="flex items-center gap-3">
            <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md border border-dashed border-primary/60 bg-surface-alt/60 text-[10px] font-medium text-text-secondary">
              Logo
            </div>
            <span className="text-[19px] font-bold leading-[22px] tracking-tight text-text">
              URQR
            </span>
          </div>

          {/* HEADER ACTIONS */}
          <div className="flex items-center gap-2.5">
            <span
              className={`hidden h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium sm:inline-flex ${
                isOnline
                  ? "bg-success-bg text-success"
                  : "bg-error-bg text-error"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline ? "bg-success" : "bg-error"
                }`}
              />
              {isOnline ? "Online" : "Offline"}
            </span>

            <span className="hidden h-9 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-text md:inline-flex">
              {today}
            </span>

            <button
              type="button"
              onClick={() => setIsTimeoutOpen(true)}
              className="urqr-focus inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-warning/35 bg-warning-bg px-3 text-xs font-semibold text-warning whitespace-nowrap cursor-pointer transition-colors hover:bg-warning/15"
            >
              <Clock size={14} className="shrink-0" aria-hidden="true" />
              <span>Timeout Modal</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((previous) => !previous)}
              aria-label="Toggle dark sepia theme"
              aria-pressed={isDark}
              className="urqr-focus inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-alt px-3 text-xs font-semibold text-text whitespace-nowrap cursor-pointer transition-colors hover:bg-border/40"
            >
              {isDark ? (
                <Sun size={14} className="shrink-0" aria-hidden="true" />
              ) : (
                <Moon size={14} className="shrink-0" aria-hidden="true" />
              )}
              <span>{isDark ? "Light" : "Dark"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* MAIN LAYOUT WITH EXACT CURVE */}
      <div className="grand-horizon-curve relative flex-1 overflow-x-hidden overflow-y-auto lg:overflow-hidden bg-bg">
        <div
          className="grand-horizon-brand-bg pointer-events-none absolute left-[-26%] top-[-22%] hidden h-[158%] w-[82%] lg:block"
          style={{
            backgroundColor: "var(--color-brand-panel, #5C3D26)",
            borderRadius: "0 52% 48% 0 / 0 68% 60% 0",
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto grid h-full min-h-full w-full max-w-[1920px] grid-cols-1 lg:grid-cols-12">
          
          {/* LEFT SECTION */}
          <section
            className="grand-horizon-brand-col bg-[#5C3D26] flex flex-col justify-between px-6 pt-8 pb-16 sm:px-10 sm:pt-10 sm:pb-20 lg:col-span-6 lg:bg-transparent lg:pl-[72px] lg:pr-14 lg:pt-12 lg:pb-24 xl:pl-[76px] xl:pr-16 xl:pt-16 xl:pb-28"
            style={{ color: "var(--color-brand-text, #FFFFFF)" }}
          >
            <div
              key={brandingKey}
              className="max-w-lg space-y-4 lg:space-y-4 xl:space-y-6 transition-opacity duration-300"
              aria-live="polite"
              aria-atomic="true"
            >
              <div
                className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] transition-opacity duration-300"
                style={{ color: "var(--color-brand-muted, #E6D8C8)" }}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-transform duration-300 ${
                    branding.matched ? "scale-125" : ""
                  }`}
                  style={{ backgroundColor: "var(--color-brand-muted, #E6D8C8)" }}
                />
                <span>
                  {visibleBrand}
                  {isTypingActive && visibleBrand.length < branding.brand.length ? (
                    <span className="ml-0.5 inline-block animate-pulse" aria-hidden="true">
                      |
                    </span>
                  ) : null}
                </span>
              </div>
              <h1 className="min-h-[3.5rem] text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:min-h-[6.75rem] lg:text-[44px] lg:leading-[54px] xl:text-[56px] xl:leading-[68px]">
                {visibleHeadline}
                {isTypingActive &&
                visibleBrand.length === branding.brand.length &&
                visibleHeadline.length < branding.headline.length ? (
                  <span className="ml-0.5 inline-block animate-pulse" aria-hidden="true">
                    |
                  </span>
                ) : null}
              </h1>
              <p
                className="min-h-[3.5rem] text-base font-normal leading-relaxed text-white/90 sm:text-lg lg:text-[18px] lg:leading-[28px] xl:text-[22px] xl:leading-[34px]"
                style={{ color: "var(--color-brand-muted, #E6D8C8)" }}
              >
                {visibleDescription}
                {isTypingActive &&
                visibleHeadline.length === branding.headline.length &&
                visibleDescription.length < branding.description.length ? (
                  <span className="ml-0.5 inline-block animate-pulse" aria-hidden="true">
                    |
                  </span>
                ) : null}
              </p>
            </div>

            {/* THREE INFORMATIONAL METRIC PILLS */}
            <div
              className="mt-10 flex flex-col items-start gap-4 sm:gap-4.5 lg:gap-5"
              aria-label="Operational highlights"
            >
              {highlights.map((highlight, index) => {
                const pillThreshold = branding.brand.length + Math.floor(branding.headline.length * 0.4) + index * 12;
                const isPillVisible = !shouldAnimateLetters || visibleCount >= pillThreshold;
                return (
                  <div
                    key={`${brandingKey}-${highlight}`}
                    className={`inline-flex h-[52px] items-center gap-3.5 rounded-full border border-white/20 px-6 text-[15px] sm:text-[16px] font-semibold leading-[24px] shadow-sm backdrop-blur-sm transition-all duration-300 hover:translate-x-1 ${
                      isPillVisible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
                    }`}
                    style={{
                      backgroundColor: "var(--color-brand-pill, rgba(139, 94, 60, 0.55))",
                      color: "var(--color-brand-text, #FFFFFF)",
                    }}
                  >
                    <Sparkles size={18} className="text-white shrink-0" aria-hidden="true" />
                    <span className="text-white whitespace-nowrap">{highlight}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* RIGHT SECTION (FORM) */}
          <section
            className="flex items-center justify-center px-6 py-8 sm:px-8 lg:col-span-6 lg:py-4 xl:py-8"
          >
            <div className="w-full max-w-[360px]">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-[52px] w-[52px] items-center justify-center rounded-[12px] bg-primary text-xl text-on-primary lg:h-[56px] lg:w-[56px] lg:text-2xl" aria-hidden="true">
                  ✦
                </div>
                <h2 className="mt-3 whitespace-pre-line text-[24px] font-semibold leading-[32px] tracking-tight text-text lg:mt-4 lg:text-[28px] lg:leading-[36px]">
                  {loginCopy.welcome}
                </h2>
              </div>

              <form
                ref={formRef}
                onSubmit={onSubmit}
                noValidate
                aria-busy={isSubmitting}
                className="mt-[28px] space-y-[20px] lg:mt-[28px] xl:mt-[40px] xl:space-y-[24px]"
              >
                {/* INLINE ERROR ALERT */}
                {feedback.isOpen && feedback.type === "error" && (
                  <Alert
                    type="error"
                    className="w-full text-left"
                  >
                    {feedback.message}
                  </Alert>
                )}

                {/* MANAGER ID */}
                <InputField
                  label={loginCopy.usernameLabel}
                  type="text"
                  autoComplete="username"
                  placeholder={loginCopy.usernamePlaceholder}
                  fieldSize="lg"
                  error={errors.username?.message}
                  {...form.register("username")}
                />

                {/* PASSWORD */}
                <InputField
                  label={loginCopy.passwordLabel}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder={loginCopy.passwordPlaceholder}
                  fieldSize="lg"
                  error={errors.password?.message}
                  suffix={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      onMouseDown={(e) => e.preventDefault()}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-alt hover:text-text cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {showPassword ? <EyeOff size={20} strokeWidth={1.8} /> : <Eye size={20} strokeWidth={1.8} />}
                    </button>
                  }
                  {...form.register("password")}
                />

                {/* BUTTON */}
                <Button
                  type="submit"
                  variant="primary"
                  size="login"
                  fullWidth
                  isLoading={isSubmitting}
                  disabled={isSubmitting}
                  className="cursor-pointer rounded-lg shadow-xs"
                >
                  {isSubmitting ? loginCopy.submittingLabel : loginCopy.submitLabel}
                </Button>
              </form>

              <PwaInstallPrompt dismissible={false} />
            </div>
          </section>
        </div>
      </div>

      <SessionTimeoutModal
        isOpen={isTimeoutOpen}
        onClose={() => setIsTimeoutOpen(false)}
        initialSeconds={60}
        onExtend={handleExtendSession}
        onLogout={handleLogout}
      />
    </main>
  );
};

export default ManagerLogin;
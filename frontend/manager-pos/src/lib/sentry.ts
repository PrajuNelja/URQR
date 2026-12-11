import * as Sentry from "@sentry/react";
import type { ErrorInfo } from "react";

const SENSITIVE_TEXT_PATTERN =
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*|([?&](?:qr_token|token|access_token|refresh_token)=)[^&\s]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi;

export function scrubSensitiveValue(input: string): string {
  return input.replace(SENSITIVE_TEXT_PATTERN, (_match, prefix) =>
    prefix ? `${prefix}[REDACTED]` : "[REDACTED]",
  );
}

export function scrubSentryEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  if (event.message) {
    event.message = scrubSensitiveValue(event.message);
  }
  if (event.user) {
    event.user = {
      ...(event.user.id ? { id: String(event.user.id) } : {}),
    };
  }
  if (event.request?.headers) {
    const cleanHeaders: Record<string, string> = {};
    for (const [key, val] of Object.entries(event.request.headers)) {
      const lower = key.toLowerCase();
      cleanHeaders[key] =
        lower === "authorization" ||
        lower === "cookie" ||
        lower === "set-cookie" ||
        lower.includes("token") ||
        lower.includes("secret")
          ? "[REDACTED]"
          : scrubSensitiveValue(String(val));
    }
    event.request.headers = cleanHeaders;
  }
  if (event.request?.url) {
    event.request.url = scrubSensitiveValue(event.request.url);
  }
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      ...(crumb.message
        ? { message: scrubSensitiveValue(crumb.message) }
        : {}),
    }));
  }
  return event;
}

let initializedDsn: string | null = null;

export function initOptionalSentry(
  appName = "manager-pos",
  dsn = import.meta.env.VITE_SENTRY_DSN,
): boolean {
  const normalizedDsn = typeof dsn === "string" ? dsn.trim() : "";
  if (!normalizedDsn) {
    return false;
  }
  if (initializedDsn === normalizedDsn) {
    return true;
  }

  Sentry.init({
    dsn: normalizedDsn,
    environment: import.meta.env.MODE,
    release: `urqr-${appName}`,
    beforeSend: (event) => scrubSentryEvent(event),
  });
  initializedDsn = normalizedDsn;
  return true;
}

export function captureBoundaryException(
  error: Error,
  errorInfo?: ErrorInfo,
  appName = "manager-pos",
  dsn = import.meta.env.VITE_SENTRY_DSN,
): boolean {
  if (!initOptionalSentry(appName, dsn)) {
    return false;
  }
  Sentry.captureException(error, {
    extra: errorInfo?.componentStack
      ? { componentStack: scrubSensitiveValue(errorInfo.componentStack) }
      : undefined,
  });
  return true;
}

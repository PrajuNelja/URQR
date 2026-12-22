import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate, useSearch } from "@tanstack/react-router";
import axios from "axios";
import { z } from "zod";

import { apiClient } from "../../../lib/apiClient";
import { useAuthStore } from "../../../lib/authStore";
import { DEFAULT_LOGIN_BRANDING } from "../Config/Login.config";
import type { BackendAuthResponse, HotelBranding, LoginFeedback } from "../Types/Login.types";


// ---------------------------------------------
// LOGIN VALIDATION (Matches @urqr/types)
// ---------------------------------------------
const LoginFormSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "Enter your username or email (2–254 characters).")
    .max(254, "Username cannot exceed 254 characters."),
  password: z
    .string()
    .min(4, "Password must be at least 4 characters.")
    .max(72, "Password cannot exceed 72 characters."),
});

export type LoginFormValues = z.infer<typeof LoginFormSchema>;

const resolveOfflineFallbackBranding = (username: string): HotelBranding | null => {
  const normalized = username.trim().toLowerCase();
  if (normalized === "pos_manager_1" || normalized.includes("horizon")) {
    return {
      matched: true,
      hotelId: "a0000000-0000-0000-0000-000000000001",
      brand: "GRAND HORIZON HOTEL & RESTAURANT",
      headline: "Grand Horizon operations, unified.",
      description:
        "Dedicated POS billing, menu control, and live settlements for Grand Horizon Hotel & Restaurant (MG Road, Bengaluru).",
      highlights: [
        "Property: MG Road, Bengaluru",
        "Settlement: INR · Cutoff 04:00",
        "Timezone: Asia/Kolkata",
      ],
    };
  }
  return null;
};

const isValidBranding = (value: unknown): value is HotelBranding => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<HotelBranding>;
  return (
    typeof candidate.brand === "string" &&
    candidate.brand.trim().length > 0 &&
    typeof candidate.headline === "string" &&
    candidate.headline.trim().length > 0 &&
    typeof candidate.description === "string" &&
    candidate.description.trim().length > 0 &&
    Array.isArray(candidate.highlights)
  );
};

// ---------------------------------------------
// MANAGER LOGIN HOOK (Day 3 Final)
// ---------------------------------------------
export const useManagerLogin = () => {
  const navigate = useNavigate();
  
  // Grab the redirect URL from TanStack Router (Day 3 Afternoon Task 2)
  const search = useSearch({ strict: false }) as { redirect?: string };

  const setAuth = useAuthStore((state) => state.setAuth);

  const [resolvedBranding, setResolvedBranding] = useState<{
    username: string;
    branding: HotelBranding;
  } | null>(null);

  const [feedback, setFeedback] = useState<LoginFeedback>({
    isOpen: false,
    type: "error",
    message: "",
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(LoginFormSchema),
    defaultValues: {
      username: "",
      password: "",
    },
    mode: "onSubmit",
  });

  const watchedUsername = useWatch({
    control: form.control,
    name: "username",
  });
  const normalizedUsername = (watchedUsername ?? "").trim().toLowerCase();

  useEffect(() => {
    if (
      normalizedUsername.length < 2 ||
      (typeof navigator !== "undefined" && navigator.onLine === false) ||
      typeof apiClient.get !== "function"
    ) {
      return;
    }

    let cancelled = false;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    const timer = window.setTimeout(() => {
      void apiClient
        .get<HotelBranding>("/auth/branding", {
          params: { username: normalizedUsername },
          signal: controller?.signal,
        })
        .then((response) => {
          if (cancelled) return;
          const nextBranding =
            isValidBranding(response?.data) && response.data.matched
              ? response.data
              : DEFAULT_LOGIN_BRANDING;
          setResolvedBranding({ username: normalizedUsername, branding: nextBranding });
        })
        .catch(() => {
          if (!cancelled) {
            setResolvedBranding({
              username: normalizedUsername,
              branding: resolveOfflineFallbackBranding(normalizedUsername) ?? DEFAULT_LOGIN_BRANDING,
            });
          }
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [normalizedUsername]);

  const branding =
    normalizedUsername.length >= 2 && resolvedBranding?.username === normalizedUsername
      ? resolvedBranding.branding
      : DEFAULT_LOGIN_BRANDING;

  const dismissFeedback = () => {
    setFeedback((previous) => ({
      ...previous,
      isOpen: false,
    }));
  };

  const onSubmit = form.handleSubmit(async (data) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setFeedback({
        isOpen: true,
        type: "error",
        message: "You are currently offline, Please try again",
      });
      return;
    }

    setIsSubmitting(true);
    dismissFeedback();

    try {
      // Day 3 Task 1: Live Backend Endpoint
      const trimmedUsername = data.username.trim();
      const response = await apiClient.post<BackendAuthResponse>(
        "/auth/login",
        {
          username: trimmedUsername,
          password: data.password,
        }
      );

      const { accessToken, refreshToken, username: responseUsername, branding: loginBranding } =
        response.data;
      const username = responseUsername || trimmedUsername;

      if (isValidBranding(loginBranding)) {
        setResolvedBranding({
          username: trimmedUsername.toLowerCase(),
          branding: loginBranding,
        });
      }

      // Day 3 Task 2 & 3: Parse JWT and store securely in Zustand
      setAuth(accessToken, refreshToken);

      const authenticatedRole = useAuthStore.getState().user?.role?.trim().toUpperCase();
      const isCook = authenticatedRole === "COOK" || authenticatedRole === "ROLE_COOK";
      const isWaiter = authenticatedRole === "WAITER" || authenticatedRole === "ROLE_WAITER";
      const targetRoute =
        isCook && (!search.redirect || search.redirect.startsWith("/pos") || search.redirect.startsWith("/waiter"))
          ? "/kitchen"
          : isWaiter && (!search.redirect || search.redirect.startsWith("/pos") || search.redirect.startsWith("/kitchen"))
            ? "/waiter"
            : search.redirect || (isCook ? "/kitchen" : isWaiter ? "/waiter" : "/pos/billing");

      setFeedback({
        isOpen: true,
        type: "success",
        message: `Welcome, ${username}. ${
          isCook ? "Opening kitchen display…" : isWaiter ? "Opening waiter floor…" : "Opening register…"
        }`,
      });

      // Keep isSubmitting = true and spin for ~1.4 seconds before navigating
      await new Promise((resolve) => setTimeout(resolve, 1400));
      void navigate({ to: targetRoute });
      
    } catch (err: unknown) {
      let errorMessage = "Unable to connect to authentication server.";

      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        const responseData = err.response?.data as { message?: string; code?: string } | undefined;
        const serverMessage = responseData?.message ? String(responseData.message) : "";
        const serverCode = responseData?.code ? String(responseData.code) : "";

        if (serverCode === "HOTEL_SUBSCRIPTION_INACTIVE") {
          errorMessage = serverMessage || "Your subscription has expired, so access is paused. Please renew to continue. For details, contact NelejaTech To Renew.";
          form.setValue("password", "", {
            shouldValidate: false,
            shouldDirty: false,
            shouldTouch: false,
          });
        } else if (status === 423 || serverCode === "ACCOUNT_LOCKED" || /lock/i.test(serverMessage)) {
          errorMessage = "Account is locked. Please contact your system administrator.";
          form.setValue("password", "", {
            shouldValidate: false,
            shouldDirty: false,
            shouldTouch: false,
          });
        } else if (status === 403 || serverCode === "ACCOUNT_DISABLED" || /disabled|inactive/i.test(serverMessage)) {
          errorMessage = "Account is disabled. Please contact your manager.";
          form.setValue("password", "", {
            shouldValidate: false,
            shouldDirty: false,
            shouldTouch: false,
          });
        } else if (status === 429) {
          errorMessage = "Too many failed login attempts. Please try again later.";
        } else if (status === 401) {
          errorMessage =
            serverMessage && !/invalid credentials|bad credentials|credentials/i.test(serverMessage)
              ? serverMessage
              : "Username or password is invalid. Please check and try again.";
          form.setValue("password", "", {
            shouldValidate: false,
            shouldDirty: false,
            shouldTouch: false,
          });
        } else if (serverMessage) {
          errorMessage = serverMessage;
        } else if (typeof navigator !== "undefined" && navigator.onLine === false) {
          errorMessage = "You are currently offline, Please try again";
        } else if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT" || status === 504) {
          errorMessage = "Connection timed out. Please try again.";
        } else if (status === 502 || status === 503) {
          errorMessage = "Service unavailable. Please try again shortly.";
        } else if (status && status >= 500) {
          errorMessage = "Server error. Please try again later.";
        } else if (!err.response) {
          errorMessage = "Cannot reach server. Please check your connection.";
        }
      }

      setIsSubmitting(false);

      setFeedback({
        isOpen: true,
        type: "error",
        message: errorMessage,
      });
    }
  });

  return {
    form,
    branding,
    feedback,
    isSubmitting,
    onSubmit,
    dismissFeedback,
    setFeedback, // 👈 ADDED THIS LINE HERE
  };
};

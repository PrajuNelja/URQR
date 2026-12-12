import type { HotelBranding } from "../Types/Login.types";

export function isWaiterHost(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.hostname.toLowerCase().startsWith("waiter.")
  );
}

export function isKitchenHost(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.hostname.toLowerCase().startsWith("kitchen.")
  );
}

export const LOGIN_COPY = {
  brand: "URQR HOSPITALITY",
  headline: "Where every table runs itself.",
  description:
    "Multi-tenant operations for the modern hotel restaurant. Enter your username to load your property.",
  welcome: "Welcome back,\nManager",
  instructions: "Please enter your credentials to access the management dashboard.",
  usernameLabel: "USERNAME",
  usernamePlaceholder: "e.g., MGR-8902",
  passwordLabel: "Password",
  passwordPlaceholder: "Enter password",
  submitLabel: "Sign In",
  submittingLabel: "Signing in…", // lowercase 'in'
  demoHint: "Demo: enter any ID and password",
} as const;

export function getLoginCopy() {
  if (isWaiterHost()) {
    return {
      ...LOGIN_COPY,
      welcome: "Welcome back,\nWaiter",
      instructions: "Please enter your credentials to access the waiter floor.",
      usernamePlaceholder: "e.g., waiter_1",
    };
  }
  if (isKitchenHost()) {
    return {
      ...LOGIN_COPY,
      welcome: "Welcome back,\nKitchen",
      instructions: "Please enter your credentials to access the kitchen display.",
      usernamePlaceholder: "e.g., cook_1",
    };
  }
  return LOGIN_COPY;
}

export const LOGIN_HIGHLIGHTS = [
  "Tenant-isolated POS & billing",
  "Live kitchen & order sync",
  "Offline-ready order queue",
] as const;

export const DEFAULT_LOGIN_BRANDING: HotelBranding = {
  matched: false,
  hotelId: null,
  brand: LOGIN_COPY.brand,
  headline: LOGIN_COPY.headline,
  description: LOGIN_COPY.description,
  highlights: [...LOGIN_HIGHLIGHTS],
};

import type { HotelBranding } from "../Types/Login.types";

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

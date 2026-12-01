
import type { SVGProps, ReactNode } from "react";
import { URQR_ICON_TONES } from "./urqrIconTokens";
import {
  CardPaymentIcon,
  CashTenderIcon,
  UpiQrIcon,
  type UrqrIconProps,
  type UrqrIconTone,
} from "./UrqrPosIcons";

// ==========================================
// AVAILABLE POS ICONS
// ==========================================

export type PosIconName =
  | "menu"
  | "menu-management"
  | "search"
  | "keyboard"
  | "billing"
  | "dashboard"
  | "logout"
  | "moon"
  | "sun"
  | "skeleton"
  | "wifi"
  | "wifi-off"
  | "sync"
  | "success"
  | "warning"
  | "close"
  | "chevron-down"
  | "cart"
  | "cash"
  | "card"
  | "upi"
  | "printer"
  | "cloud-sync"
  | "offline-buffered"
  | "centrifugo-connected"
  | "printer-ready";

// ==========================================
// ICON PROPERTIES
// ==========================================

export type PosPaymentIconName = "cash" | "card" | "upi";
type InlinePosIconName = Exclude<PosIconName, PosPaymentIconName>;

export interface PosIconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  name: PosIconName;
  size?: number | string;
  strokeWidth?: number | string;
  tone?: UrqrIconTone;
}

// ==========================================
// REUSABLE SVG ICON LIBRARY
// ==========================================

const icons: Record<InlinePosIconName, ReactNode> = {

  // MENU

  menu: (
    <>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </>
  ),

  // MENU MANAGEMENT (DAY 9 /pos/menu SIDEBAR ROUTE)
  // Preserves "menu" above for PosHeader mobile navigation toggle.

  "menu-management": (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8.5 3v18" />
      <path d="M12 8h4.5" />
      <path d="M12 12h4.5" />
      <path d="M12 16h3" />
    </>
  ),

  // SEARCH

  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35" />
    </>
  ),

  // VIRTUAL KEYBOARD

  keyboard: (
    <>
      <rect
        x="2"
        y="5"
        width="20"
        height="14"
        rx="2"
      />

      <path d="M6 9h.01 M10 9h.01 M14 9h.01 M18 9h.01" />

      <path d="M6 12h.01 M10 12h.01 M14 12h.01 M18 12h.01" />

      <path d="M8 15h8" />
    </>
  ),

  // BILLING / RECEIPT

  billing: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16l3-2 2 2 3-2 3 2 3-2 2 2V8z" />

      <line
        x1="9"
        y1="13"
        x2="15"
        y2="13"
      />
    </>
  ),

  // DASHBOARD

  dashboard: (
    <>
      <rect
        x="3"
        y="3"
        width="7"
        height="9"
        rx="1"
      />

      <rect
        x="14"
        y="3"
        width="7"
        height="5"
        rx="1"
      />

      <rect
        x="14"
        y="12"
        width="7"
        height="9"
        rx="1"
      />

      <rect
        x="3"
        y="16"
        width="7"
        height="5"
        rx="1"
      />
    </>
  ),

  // LOGOUT

  logout: (
    <>
      <path d="M10 17l5-5-5-5" />

      <path d="M15 12H3" />

      <path d="M13 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
    </>
  ),

  // DARK THEME

  moon: (
    <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472 7 7 0 0 0 9.473 9.472Z" />
  ),

  // LIGHT THEME

  sun: (
    <>
      <circle cx="12" cy="12" r="4" />

      <path d="M12 2v2 M12 20v2" />

      <path d="m4.93 4.93 1.42 1.42" />

      <path d="m17.66 17.66 1.41 1.41" />

      <path d="M2 12h2 M20 12h2" />

      <path d="m6.34 17.66-1.41 1.41" />

      <path d="m19.07 4.93-1.41 1.41" />
    </>
  ),

  // SKELETON LOADING

  skeleton: (
    <>
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063L2 12l6.5-2.063A2 2 0 0 0 9.937 8.5L12 2l2.063 6.5A2 2 0 0 0 15.5 9.937L22 12l-6.5 2.063a2 2 0 0 0-1.437 1.437L12 22z" />

      <path d="M5 3v4 M3 5h4" />
    </>
  ),

  // ==========================================
  // ONLINE NETWORK & CLOUD SYNC
  // Original Day 4 SVG: urqr-status-cloud-sync.svg
  // ==========================================

  "cloud-sync": (
    <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9ZM8.75 15.5v-4.75M7.25 12.25 8.75 10.75l1.5 1.5M13.25 10.75v4.75M11.75 14 13.25 15.5l1.5-1.5" />
  ),

  wifi: (
    <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9ZM8.75 15.5v-4.75M7.25 12.25 8.75 10.75l1.5 1.5M13.25 10.75v4.75M11.75 14 13.25 15.5l1.5-1.5" />
  ),

  // ==========================================
  // OFFLINE NETWORK & BUFFERED
  // Original Day 4 SVG: urqr-status-offline-buffered.svg
  // ==========================================

  "offline-buffered": (
    <path d="M9.2 5.2A5.5 5.5 0 0 1 15.3 7h1.2a3.75 3.75 0 0 1 1.65 7.12M13.5 14.5H6a3.5 3.5 0 0 1-.82-6.9M4 3.5 18 16.5M6 18.5h12M8.5 21.25h7" />
  ),

  "wifi-off": (
    <path d="M9.2 5.2A5.5 5.5 0 0 1 15.3 7h1.2a3.75 3.75 0 0 1 1.65 7.12M13.5 14.5H6a3.5 3.5 0 0 1-.82-6.9M4 3.5 18 16.5M6 18.5h12M8.5 21.25h7" />
  ),

  // ==========================================
  // SYNCHRONIZATION
  // Original Day 4 SVG: urqr-status-cloud-sync.svg
  // ==========================================

  sync: (
    <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9ZM8.75 15.5v-4.75M7.25 12.25 8.75 10.75l1.5 1.5M13.25 10.75v4.75M11.75 14 13.25 15.5l1.5-1.5" />
  ),

  // ==========================================
  // CENTRIFUGO REAL-TIME STREAM
  // Original Day 4 SVG: urqr-status-centrifugo-connected.svg
  // ==========================================

  "centrifugo-connected": (
    <>
      <circle cx="12" cy="12" r="2.25" />
      <path d="M8.11 8.11a5.5 5.5 0 0 0 0 7.78M15.89 8.11a5.5 5.5 0 0 1 0 7.78M5.28 5.28a9.5 9.5 0 0 0 0 13.44M18.72 5.28a9.5 9.5 0 0 1 0 13.44" />
    </>
  ),

  // SUCCESS

  success: (
    <path d="M20 6L9 17l-5-5" />
  ),

  // WARNING

  warning: (
    <>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />

      <line
        x1="12"
        y1="9"
        x2="12"
        y2="13"
      />

      <line
        x1="12"
        y1="17"
        x2="12.01"
        y2="17"
      />
    </>
  ),

  // CLOSE / CROSS MARK

  close: (
    <>
      <line
        x1="18"
        y1="6"
        x2="6"
        y2="18"
      />

      <line
        x1="6"
        y1="6"
        x2="18"
        y2="18"
      />
    </>
  ),

  // CHEVRON DOWN

  "chevron-down": (
    <polyline points="6 9 12 15 18 9" />
  ),

  // SHOPPING CART

  cart: (
    <>
      <path d="M3 3h2l3.5 12h10l3-9H6" />

      <circle
        cx="9"
        cy="20"
        r="1.5"
      />

      <circle
        cx="18"
        cy="20"
        r="1.5"
      />
    </>
  ),

  // ==========================================
  // PRINTER READY
  // Original Day 4 SVG: urqr-status-printer-ready.svg
  // ==========================================

  printer: (
    <path d="M6 9V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.5M18 12h.01M6 14h6.5M6 14v6a1 1 0 0 0 1 1h4.5M15 18.5 17 20.5 21.5 16" />
  ),

  "printer-ready": (
    <path d="M6 9V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.5M18 12h.01M6 14h6.5M6 14v6a1 1 0 0 0 1 1h4.5M15 18.5 17 20.5 21.5 16" />
  ),
};

function isPaymentIconName(name: PosIconName): name is PosPaymentIconName {
  return name === "cash" || name === "card" || name === "upi";
}

// ==========================================
// NAMED PAYMENT ICON VARIANTS (DAY 4 ASSETS)
// ==========================================

export function CashIcon({
  size = 24,
  strokeWidth = 1.35,
  tone = "inherit",
  className,
  ...props
}: UrqrIconProps) {
  return (
    <CashTenderIcon
      size={size}
      strokeWidth={strokeWidth}
      tone={tone}
      className={`shrink-0 ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

export function UpiIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  ...props
}: UrqrIconProps) {
  return (
    <UpiQrIcon
      size={size}
      strokeWidth={strokeWidth}
      tone={tone}
      className={`shrink-0 ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

export function CardIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  ...props
}: UrqrIconProps) {
  return (
    <CardPaymentIcon
      size={size}
      strokeWidth={strokeWidth}
      tone={tone}
      className={`shrink-0 ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

export { CashTenderIcon, CardPaymentIcon, UpiQrIcon };

export function MenuManagementIcon({
  size = 20,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  ...props
}: Omit<UrqrIconProps, "name">) {
  const isHidden =
    props["aria-hidden"] === true || props["aria-hidden"] === "true";

  return (
    <PosIcon
      {...props}
      name="menu-management"
      size={size}
      strokeWidth={strokeWidth}
      tone={tone}
      className={className}
      aria-label={
        isHidden ? undefined : (props["aria-label"] ?? "Menu Management")
      }
    />
  );
}

// ==========================================
// REUSABLE POS ICON COMPONENT
// ==========================================

export function PosIcon({
  name,
  size = 20,
  strokeWidth,
  tone = "inherit",
  className,
  ...props
}: PosIconProps) {
  const mergedClassName = `shrink-0 ${className ?? ""}`.trim();

  if (isPaymentIconName(name)) {
    switch (name) {
      case "cash":
        return (
          <CashTenderIcon
            size={size}
            strokeWidth={strokeWidth ?? 1.35}
            tone={tone}
            className={mergedClassName}
            {...props}
          />
        );
      case "upi":
        return (
          <UpiQrIcon
            size={size}
            strokeWidth={strokeWidth ?? 1.75}
            tone={tone}
            className={mergedClassName}
            {...props}
          />
        );
      case "card":
        return (
          <CardPaymentIcon
            size={size}
            strokeWidth={strokeWidth ?? 1.75}
            tone={tone}
            className={mergedClassName}
            {...props}
          />
        );
    }
  }

  const hasAriaLabel = Boolean(props["aria-label"]);
  const a11yProps = hasAriaLabel
    ? { role: props.role ?? "img" }
    : { "aria-hidden": true as const };
  const strokeColor =
    tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={strokeColor}
      strokeWidth={strokeWidth ?? 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      className={mergedClassName}
      {...a11yProps}
      {...props}
    >
      {icons[name]}
    </svg>
  );
}

export default PosIcon;

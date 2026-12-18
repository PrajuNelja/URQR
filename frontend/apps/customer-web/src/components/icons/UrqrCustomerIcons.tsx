import type { SVGProps } from "react";

const URQR_ICON_TONES = {
  primary: "var(--urqr-primary, #8B5E3C)",
  primaryDark: "var(--urqr-primary-active, #5C3D26)",
  text: "var(--urqr-text, #3B2A1E)",
  textSecondary: "var(--urqr-text-muted, #7A6A5A)",
  success: "var(--urqr-success, #3F6B3A)",
  warning: "var(--urqr-warning, #B45309)",
  error: "var(--urqr-error, #B91C1C)",
  disabled: "var(--urqr-disabled-text, #8E7F6C)",
  onPrimary: "var(--urqr-on-primary, #FFFFFF)",
} as const;

export type UrqrIconTone = keyof typeof URQR_ICON_TONES | "inherit";

export interface UrqrIconProps
  extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  size?: number | string;
  strokeWidth?: number | string;
  tone?: UrqrIconTone;
}

/**
 * Official URQR SVG Icons aligned to `URQR_Day4_Asset_Library_Release_v1.0.0` & QR stickers branding.
 */
export function CashTenderIcon({
  size = 24,
  strokeWidth = 1.35,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const isDuotone = tone === "primaryDark" || tone === "primary";
  const strokeColor = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={strokeColor}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      {isDuotone ? (
        <>
          <rect
            x="2.21"
            y="8.35"
            width="17.45"
            height="9.09"
            rx="1.25"
            transform="rotate(-8 2.21 8.35)"
            fill="var(--urqr-border, #E4D8C3)"
          />
          <rect
            x="4.21"
            y="8.92"
            width="17.45"
            height="9.09"
            rx="1.25"
            fill="var(--urqr-surface-alt, #FAF3E6)"
          />
          <circle
            cx="12.93"
            cy="13.46"
            r="2.95"
            fill="var(--urqr-surface, #FFFDF8)"
            strokeWidth="1.2"
          />
        </>
      ) : (
        <>
          <path d="M4.2 17.65a1.25 1.25 0 0 1-1.35-1.08l-.92-6.56a1.25 1.25 0 0 1 1.07-1.41l14.79-2.08a1.25 1.25 0 0 1 1.41 1.06l.19 1.34" />
          <rect x="4.21" y="8.92" width="17.45" height="9.09" rx="1.25" />
          <circle cx="12.93" cy="13.46" r="2.95" strokeWidth="1.2" />
        </>
      )}
      <path
        d="M12.19 12.24H13.84L13.74 12.51H13.23C13.34 12.57 13.42 12.66 13.45 12.75H13.84L13.74 13.0H13.47C13.44 13.35 13.17 13.6 12.69 13.65L13.5 14.7H13.04L12.17 13.64V13.4H12.56C12.88 13.4 13.06 13.25 13.09 13.0H12.1L12.19 12.75H13.04C12.99 12.59 12.83 12.51 12.57 12.51H12.1Z"
        fill={strokeColor}
        stroke="none"
      />
    </svg>
  );
}

export function CardPaymentIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <rect height="14" rx="2" width="20" x="2" y="5" />
      <rect height="3" rx=".5" width="3.5" x="5.5" y="12.5" />
      <path d="M2 9.5h20M12.5 15h6" />
    </svg>
  );
}

export function UpiQrIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <rect height="6.5" rx="1" width="6.5" x="3" y="3" />
      <rect height="6.5" rx="1" width="6.5" x="14.5" y="3" />
      <rect height="6.5" rx="1" width="6.5" x="3" y="14.5" />
      <path d="M6.25 6.25h.01M17.75 6.25h.01M6.25 17.75h.01M14.5 14.5h2.5v2.5M21 14.5v2.5M14.5 20.5h2.5M19.5 19.5H21V21" />
    </svg>
  );
}

export function CashPayIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <path d="M22 12.25V6.5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9M7.25 7.75h4.75M7.25 10.25h4.75M8.75 7.75a2.1 2.1 0 0 1 0 4.2H7.25l3.5 2.3M15.5 18.25l2 2 4.25-4.5" />
    </svg>
  );
}

export function QuickSearchIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <circle cx="10.5" cy="10.5" r="7.5" />
      <path d="M21 21l-5.2-5.2M11.25 6.75 8.75 10.5h3.5l-2.5 3.75" />
    </svg>
  );
}

export function VoidCartIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <circle cx="9.25" cy="19.75" r="1.35" />
      <circle cx="17.25" cy="19.75" r="1.35" />
      <path d="M2.5 4h2.75l2.2 10.2a1.5 1.5 0 0 0 1.47 1.18h8.7a1.5 1.5 0 0 0 1.46-1.15L20.75 7.5H6M11.65 9.55l3.7 3.7M15.35 9.55l-3.7 3.7" />
    </svg>
  );
}

export function CentrifugoConnectedIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <circle cx="12" cy="12" r="2.25" />
      <path d="M8.11 8.11a5.5 5.5 0 0 0 0 7.78M15.89 8.11a5.5 5.5 0 0 1 0 7.78M5.28 5.28a9.5 9.5 0 0 0 0 13.44M18.72 5.28a9.5 9.5 0 0 1 0 13.44" />
    </svg>
  );
}

export function OfflineBufferedIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <path d="M9.2 5.2A5.5 5.5 0 0 1 15.3 7h1.2a3.75 3.75 0 0 1 1.65 7.12M13.5 14.5H6a3.5 3.5 0 0 1-.82-6.9M4 3.5 18 16.5M6 18.5h12M8.5 21.25h7" />
    </svg>
  );
}

export function PrinterReadyIcon({
  size = 24,
  strokeWidth = 1.75,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <path d="M6 9V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.5M18 12h.01M6 14h6.5M6 14v6a1 1 0 0 0 1 1h4.5M15 18.5 17 20.5 21.5 16" />
    </svg>
  );
}

/**
 * Brand Storefront / Hospitality Cloche Crest aligned with `urqr-placeholder-store-emblem-512.svg`
 */
export function StoreEmblemIcon({
  size = 24,
  tone = "primaryDark",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const strokeColor = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={strokeColor}
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <path d="M4.5 10.5 6 6.2h12l1.5 4.3" fill="var(--urqr-bg, #F5EEE0)" />
      <path d="M4.5 10.5c0 1.7 1.7 2.4 3.1 1.5 1 .9 2.7.9 3.7 0 1 .9 2.7.9 3.7 0 1.4.9 3.1.2 3.1-1.5" />
      <path d="M6.2 12.2v6.3h11.6v-6.3" />
      <rect
        x="10.2"
        y="14.2"
        width="3.6"
        height="4.3"
        rx="0.6"
        fill="var(--urqr-primary, #8B5E3C)"
      />
      <path d="M3.5 18.5h17" />
    </svg>
  );
}

/**
 * Live Kitchen Order Tracker cloche + radar signal icon matching header action buttons.
 */
export function OrderTrackerIcon({
  size = 18,
  strokeWidth = 1.85,
  tone = "inherit",
  className,
  style,
  ...props
}: UrqrIconProps) {
  const color = tone === "inherit" ? "currentColor" : URQR_ICON_TONES[tone];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
      {...props}
    >
      <path d="M3.5 18.5h17" />
      <path d="M5.5 18.5a6.5 6.5 0 0 1 13 0" />
      <path d="M12 10v2" />
      <path d="M10.2 10h3.6" />
      <path d="M16.2 5.8a4.2 4.2 0 0 1 2.8 2.8" />
      <path d="M17.8 3.2a7 7 0 0 1 3.8 3.8" />
    </svg>
  );
}

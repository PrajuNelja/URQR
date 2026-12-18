/**
 * Centralized typography, font-size, icon-size, button-size, and theme tokens
 * for all WaiterTablet components.
 */

export const WAITER_ICON_SIZES = {
  xs: 14,
  sm: 16,
  md: 18,
  lg: 24,
  chair: 44,
} as const;

export const WAITER_TYPOGRAPHY = {
  pageTitle:
    "text-base sm:text-lg font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0]",
  sectionTitle:
    "text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]",
  cardTitle:
    "text-xs sm:text-sm font-bold text-[#2B1F17] dark:text-[#F5EEE0]",
  body: "text-xs sm:text-sm text-[#2B1F17] dark:text-[#F5EEE0]",
  muted: "text-xs text-[#78695B] dark:text-[#BFAEA0]",
  monoLabel: "text-xs font-mono text-[#78695B] dark:text-[#BFAEA0]",
  kitchenTicketBadge: "rounded-lg border px-2.5 py-1 text-xs font-extrabold",
  kitchenItemStatus: "text-xs font-bold text-[#78695B] dark:text-[#BFAEA0]",
  priceLg:
    "text-lg sm:text-xl font-extrabold font-mono text-[#FEF6E7] tabular-nums",
} as const;

export const WAITER_THEME = {
  pageShell:
    "bg-[#FAF3E6] dark:bg-[#1A1410] text-[#2B1F17] dark:text-[#F5EEE0]",
  surfaceCard:
    "bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-[#2B1F17] dark:text-[#F5EEE0]",
  surfaceAlt:
    "bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A]",
  summaryDarkBox: "bg-[#2B1F17] text-[#FFFDF9] rounded-2xl",
  primaryBtn: "bg-[#8A5634] hover:bg-[#734527] text-[#FFFDF9]",
  successBtn: "bg-[#2A7B46] hover:bg-[#23663A] text-[#FFFDF9]",
  customerCashBtn: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]",
  errorBanner:
    "rounded-xl bg-[#FEF6E7] border border-[#F3D9A4] px-3 py-2 text-xs font-semibold text-[#92400E]",
} as const;

export const WAITER_BUTTON_SIZES = {
  serveAction:
    "rounded-xl bg-[#2A7B46] px-3.5 py-1.5 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer shrink-0",
  primaryFull:
    "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition cursor-pointer",
  iconSquare:
    "w-10 h-10 rounded-xl border inline-flex items-center justify-center transition cursor-pointer shrink-0",
} as const;

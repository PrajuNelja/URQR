# Lighthouse Accessibility & UX Audit Fixes (Stage 2)

## Overview
This document summarizes the accessibility fixes applied across the 4 Manager POS routes (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`) following the Lighthouse and UX audit checklist.

## Audit Scores Summary

| Route | Before (A11y / BP) | After (A11y / BP) |
| --- | --- | --- |
| `/login` (port `4173`) | `95` / `100` | `95` / `100` |
| `/pos/billing` (port `5173`) | `86` / `100` | `97` / `100` |
| `/pos/dashboard` (port `5173`) | `99` / `100` | `100` / `100` |
| `/pos/menu` (port `5173`) | `100` / `100` | `100` / `100` |

## Changes Made

### 1. Billing Screen (`/pos/billing`)
- **ARIA Role & Attribute Alignment** ([`Tabs.tsx`](../frontend/manager-pos/src/components/Header/Tabs.tsx))
  - Added `role="tab"` to the `<button>` elements inside `role="tablist"` so `aria-selected` matches its role and `tablist` contains valid `tab` children.
- **Product Card Placeholder Contrast** ([`components.css`](../frontend/manager-pos/src/styles/components.css))
  - Updated `.urqr-billing-screen .pos-product-card__image` text color from `#B5A898` to `#5E5042` on `#F0EAE1` background to meet the `>= 4.5:1` WCAG AA contrast ratio.

### 2. Dashboard Screen (`/pos/dashboard`)
- **Sequential Heading Order** ([`DashboardBreakdown.tsx`](../frontend/manager-pos/src/components/Dashboard/DashboardBreakdown.tsx))
  - Changed the `Top 5 Selling Items` heading from `<h3>` to `<h2>` so headings descend sequentially from `<h1>` without skipping levels.

## Verification
- `pnpm --dir frontend run lint` — passed.
- `pnpm --dir frontend run typecheck` — passed.
- `pnpm --dir frontend --filter manager-pos exec vitest run --pool=threads --no-file-parallelism src/pages/Table_Management/Components/Billing` — 8 test files, 98 tests passed.
- `pnpm --dir frontend --filter manager-pos exec vitest run --pool=threads --no-file-parallelism src/components/Dashboard` — 5 test files, 29 tests passed.

## Day 12 Stage 2 Re-Audit on `:4173` Preview (`7084988`)
- **`/login`** (`lighthouse` 12.8.2 `--preset=desktop`): **Perf `97` | A11y `100` | BP `96` | SEO `91`** (`FCP 1.0 s`, `LCP 1.0 s`, `TBT 0 ms`, `CLS 0.001`)
- **`/pos/billing`** (authenticated CDP `:4173`): **Perf `62` | A11y `100` | BP `96` | SEO `91`** (`FCP 3.7 s`, `LCP 3.8 s`, `TBT 0 ms`, `CLS 0.001`)
- **`/pos/dashboard`** (authenticated CDP `:4173`): **Perf `99` | A11y `100` | BP `96` | SEO `91`** (`FCP 0.1 s`, `LCP 0.2 s`, `TBT 100 ms`, `CLS 0.001`)
- **`/pos/menu`** (authenticated CDP `:4173`): **Perf `94` | A11y `100` | BP `96` | SEO `91`** (`FCP 0.1 s`, `LCP 0.2 s`, `TBT 190 ms`, `CLS 0.001`)
- **`1366x768` & `1920x1080` Screenshots:** Captured across all 4 routes with `0` horizontal overflow, `0` console errors, `0` HTTP `>= 400` errors, and active Service Worker.

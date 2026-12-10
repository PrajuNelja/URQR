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

---

## Phase 2 Final Closeout 5-Route Re-Audit on `:4173` Preview (`e315660`)
- **Auditor:** Manjunatha S (`@Manjunatha-S`) · **Date:** `2026-12-08` · **Tool:** `lighthouse 12.8.2` (`--preset=desktop`, Incognito CDP on `http://localhost:4173`)

| Route | Perf | A11y | BP | SEO | FCP | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/login` | `98` | `100` | `96` | `91` | `0.8 s` | `1.0 s` | `80 ms` | `0` |
| `/pos/billing` | `98` | `96` | `96` | `91` | `0.2 s` | `0.7 s` | `100 ms` | `0` |
| `/pos/dashboard` | `100` | `98` | `96` | `91` | `0.2 s` | `0.4 s` | `30 ms` | `0` |
| `/pos/menu` | `95` | `100` | `96` | `91` | `0.2 s` | `0.5 s` | `170 ms` | `0.002` |
| `/kitchen` | `92` | `100` | `96` | `91` | `0.2 s` | `1.4 s` | `150 ms` | `0` |

### Gate Notes & Observations
- **Performance (`>= 90`) & Best Practices (`>= 95`):** All 5 routes PASS (`Perf 92–100`, `BP 96`).
- **Accessibility (`100`):** `/login`, `/pos/menu`, and `/kitchen` achieved `100` A11y.
  - `/pos/billing` (`96` A11y): `color-contrast` flag on a foreground/background pair (frontend locked during freeze; noted for UI polish).
  - `/pos/dashboard` (`98` A11y): `heading-order` flag for non-sequential heading level (frontend locked during freeze; noted for UI polish).

### Exact Phase 1 A11y Polish Selectors (For Frontend `100` A11y)
- **`/pos/billing` (`96` → `100`, `color-contrast`):**
  - **Selector:** `section.bg-surface > div.urqr-billing-cart-heading > div.urqr-billing-cart-heading-info > p`
  - **Snippet:** `<p>`
  - **Observed Issue:** Contrast ratio `4.37:1` (`#81776e` on `#ffffff`, `12px` normal) vs. required `>= 4.5:1`. Darkening text token (e.g. `#6B5A4D` or `#5E5042`) resolves it.
- **`/pos/dashboard` (`98` → `100`, `heading-order`):**
  - **Selector:** `main.flex-1 > div.flex > div.w-full > h3.mb-1`
  - **Snippet:** `<h3 class="mb-1 text-lg font-bold text-text">`
  - **Observed Issue:** Non-sequential heading jump (`h3` without preceding `h2` in that block). Changing to `<h2>` resolves it.
- **Prod Health & Realtime Channel Isolation (`:8080` + `:8000`):**
  - `node scripts/health-preflight.js` PASS (`liveness: UP`, `readiness: UP`).
  - `/api/v1/realtime/token` for `COOK` (`qa_cook_day13@urqr.test`) returns `kitchenChannel: hotel:a0000000-0000-0000-0000-000000000001:kitchen` only (`subscriptionToken: null`, `catalogSubscriptionToken: null`).
  - Note: `PosLayout` background hooks still trigger an expected RBAC `403` on non-kitchen endpoints when `COOK` is logged in; `/api/v1/kitchen/orders` succeeds with `200`.

---

## Phase 3 Final Gate Verification (`2026-12-09`, `56c9e0c`)
- **Auditor:** Manjunatha S (`@Manjunatha-S`) · **Tool:** `lighthouse 12.8.2` (Incognito headless Chrome)

| App & Viewport | Route | Perf | A11y | BP | SEO | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Customer Web Mobile (`:4174`, `360x800`) | `/h/a0000000-0000-0000-0000-000000000001/t/T01` | `49` | `100` | `100` | `91` | `qa/evidence/lh-phase3-menu-mobile.json` |
| Customer Web Mobile (`:4174`, `360x800`) | `/order/GRA202612090053?token=[REDACTED]` | `63` | `96` | `100` | `91` | `qa/evidence/lh-phase3-tracker-mobile.json` |
| Customer Web Mobile (`:4174`, `360x800`) | `/invalid-qr` | `86` | `100` | `100` | `91` | `qa/evidence/lh-phase3-invalid-mobile.json` |
| Manager POS Desktop (`:4173`) | `/login` | `89` | `100` | `96` | `91` | CDP Incognito (`FCP 1.1s, LCP 1.1s, CLS 0.001`) |
| Manager POS Desktop (`:4173`, auth) | `/pos/billing` | `82` | `100` | `96` | `91` | CDP Incognito (`FCP 0.1s, LCP 1.8s, CLS 0`) |
| Manager POS Desktop (`:4173`, auth) | `/pos/dashboard` | `48` | `100` | `96` | `91` | CDP Incognito (`FCP 0.3s, LCP 3.8s, CLS 0.409`) |
| Manager POS Desktop (`:4173`, auth) | `/pos/menu` | `97` | `100` | `96` | `91` | CDP Incognito (`FCP 0.1s, LCP 0.5s, CLS 0.003`) |
| Manager POS Desktop (`:4173`, auth) | `/kitchen` | `86` | `100` | `96` | `91` | CDP Incognito (`FCP 0.1s, LCP 1.2s, CLS 0.04`) |

### Phase 3 Mobile Tracker A11y Regression Note (`56c9e0c`)
- **`/order/:orderId` (`96` A11y, `color-contrast`):**
  - **Selector:** `main#main-content > div.flex > div.flex > a.urqr-focus`
  - **Issue:** Contrast ratio `3.3:1` (foreground `#141413` on background `#8b5e3c`, `14px` bold) vs. required `>= 4.5:1` on the newly added payment CTA link (`frontend/**` locked for QA). Switching text to `#ffffff` (or darkening button background) restores `100` A11y.

### Additional Phase 3 Gate Results (`56c9e0c`)
- **Live 3-Viewport Playwright E2E (`--workers=1`, 0 mocks):** **66 / 66 PASSED** (`POS-Counter-1366x768`: 31/31, `POS-Desktop-1920x1080`: 31/31, `Customer-Mobile-360x800`: 4/4) — `qa/evidence/playwright-results.json` & `qa/evidence/playwright-summary.json`.
- **k6 Phase 3 QR Load (`phase3-customer-qr-load.js`, `ENABLE_ORDER_BURST=true`, 621 reqs):** **0.00% 5xx**, **100% public menu pass**; `PublicApiRateLimitFilter` triggered `429` under 5-VU order burst (`12.23%` non-2xx, `p(95)=933.05ms` local) — `qa/evidence/k6-phase3-qr-summary.json`.
- **Prod Dry-Run (`SPRING_PROFILES_ACTIVE=prod`, `OUTBOX_ENABLED=true`, Flyway V26):** `node scripts/health-preflight.js` **PASS** (`liveness`/`readiness` `UP`), `/v3/api-docs` & `/swagger-ui/index.html` blocked (`500`), Redis `PONG`, Centrifugo `/health` `200`, `:4173` & `:4174` PWA `manifest.webmanifest` + `sw.js` `200`.
- **CI Status (`56c9e0c` on `develop`):** **4 / 4 workflows green** (`URQR CI Pipeline`, `URQR QA Performance Pipeline`, `Stack Compliance`, `URQR QA API Newman Pipeline`).


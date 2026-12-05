# Stage 2 Verification & Performance Fixes — Vennela (`@vennela`)

**Date:** 2026-12-05  
**Role:** Frontend Core, Centrifugo & PWA Lead  
**Window:** Window A (1st FE Merge)  
**Stage 2 Commit:** `c260bfa` (*"stage2 completed"*, merged into `develop` via `cf2a987` and released in `v0.2.0` at `467b72d`)  
**Preview URL:** `http://localhost:4173/`

---

## 1. Stage 2 Scope

1. Defer `orderApi` & `PosLayoutContext` from `/login` route to cut `880 ms` TBT identified in [`STAGE2_UNDERPERFORMANCE_ANALYSIS.md`](./STAGE2_UNDERPERFORMANCE_ANALYSIS.md).
2. Guard `/actuator/health/readiness` polling so `:4173` preview targets the live `:8080` backend without flooding unauthenticated `/login` page loads.
3. Re-verify `lint`, `typecheck`, `vitest`, `build`, and PWA readiness on `:4173` Incognito.

---

## 2. Changes Implemented

| File | Change Summary | Purpose |
| --- | --- | --- |
| `frontend/manager-pos/src/AppRouter.tsx` | Lazy-loaded `PosLayout`, `Billing`, and `Showcase` (`React.lazy` + `<Suspense>` fallbacks `PosLayoutRouteView`, `BillingRouteView`, `ShowcaseRouteView`) | Defers `PosLayoutContext`, `PosLayout`, `PosHeader`, `PosSidebar`, `Billing`, and `Showcase` out of `/login` |
| `frontend/manager-pos/src/pages/Table_Management/Hooks/useOfflineOrderReplay.ts` | Replaced static `submitOrder` import from `orderApi` with `import type { OrderPayload }` + dynamic `await import("../Components/Billing/orderApi")` inside `run()` | Breaks `App → NetworkBanner → useOfflineOrderReplay → orderApi` static dependency chain on `/login` |
| `frontend/manager-pos/vite.config.ts` | Extracted `sharedBackendProxy` and added explicit `preview` config (`host: "0.0.0.0"`, `port: 4173`, `strictPort: true`, `proxy: sharedBackendProxy`) | Ensures `:4173` preview proxies `/api/v1` and `/actuator` to `:8080` and `/connection/websocket` to `:8000` |
| `frontend/manager-pos/src/pages/Table_Management/Hooks/useNetworkStatus.ts` | Added `resolveHealthProbeUrl()`, in-flight probe deduplication (`inFlightProbe`), and HTML fallback / non-`UP` JSON rejection in `probeBackendHealth()` | Prevents false `Online` status from static `text/html` fallback and eliminates duplicate concurrent readiness requests |
| `frontend/manager-pos/src/pages/Table_Management/Hooks/useNetworkStatus.test.ts` | Added unit tests for HTML fallback rejection (`text/html`) and explicit/proxied probe URL resolution | Verifies readiness probe guards in Vitest |
| `frontend/manager-pos/src/pages/Table_Management/Components/ManagerLogin.tsx` | Updated `useNetworkStatus(false)` | Uses browser `online`/`offline` events on `/login` without launching a duplicate readiness polling loop |
| `frontend/manager-pos/src/components/NetworkBanner/NetworkBanner.tsx` | Passed `import.meta.env.MODE !== "test" && Boolean(token && tenantId)` to `useNetworkStatus(...)` | Gates `/actuator/health/readiness` polling to authenticated POS sessions so `/login` hits network-idle cleanly |

---

## 3. Verification Results

### A. Build, Bundle Split & Quality Gates
- **TypeScript (`pnpm.cmd --dir frontend run typecheck`):** **PASS** (`0` errors).
- **ESLint (`pnpm.cmd --dir frontend exec eslint manager-pos/src`):** **PASS** (`0` errors, `0` warnings).
- **Vitest (`pnpm.cmd --dir frontend run test:run --maxWorkers=1`):** **PASS** (`74/74` files, `477/477` tests — all `475` existing + `2` new `useNetworkStatus` tests).
- **Production Build (`pnpm.cmd --dir frontend run build`):** **PASS** (`3038` modules in `2.80s`; `dist/sw.js`, `41` precache entries / `2647.23 KiB`).
- **Entry Bundle Reduction:**
  - Before Stage 2: `index-*.js` was `662.02 kB` (`191.43 kB` gzip).
  - After Stage 2: `index-CMghJRnG.js` dropped to **`378.38 kB` (`110.78 kB` gzip)** (`-283.64 kB` / `-42.8%`).
  - Deferred route/API chunks emitted separately: `orderApi-DSUCVNPN.js` (`5.12 kB`), `PosLayoutContext-DElu59XJ.js` (`6.68 kB`), `PosLayout-D3F4h7rI.js` (`58.16 kB`), `Billing-Dbu35XU1.js` (`100.56 kB`), `Showcase-BaaosJ9l.js` (`28.59 kB`).

### B. `:4173` Incognito Chrome Verification (`http://localhost:4173/login`)
- **Deferred Chunks Confirmed (`deferredAbsentOnLogin`):**
  - `orderApiLoaded: false`
  - `posLayoutContextLoaded: false`
  - `posLayoutLoaded: false`
  - `billingLoaded: false`
  - `dashboardLoaded: false`
  - `menuLoaded: false`
  - `showcaseLoaded: false`
- **Readiness Poll Guard Confirmed:**
  - `readinessPolledOnLogin: false` (`0` `/actuator/health/readiness` requests during `/login` load).
  - `http://localhost:4173/actuator/health/readiness` via preview proxy → `200 {"status": "UP"}`.
- **Measured `/login` TBT (`PerformanceObserver` `longtask`):** **`82 ms`** (down from **`880 ms`**; 2 tasks: `130 ms` and `52 ms`).
- **PWA Readiness (`:4173` Incognito):**
  - Service Worker `http://localhost:4173/sw.js`: `activated`
  - Manifest: `manifestOk: true` (`start_url: "/pos/billing"`, `display: "standalone"`, `viewport` meta, `theme-color`, `apple-touch-icon`)
  - Offline `/login` reload: `offlineLoginOk: true`
  - *(Formal Lighthouse CLI audit was run separately by Manasa and recorded on `v0.2.0` at `467b72d`.)*

---

## 4. Git Status Note
- Stage 2 changes were committed on `vennela` (`c260bfa`) and merged into `develop` (`cf2a987`).
- No commits or pushes were performed by the assistant without permission.

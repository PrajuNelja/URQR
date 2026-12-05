# Stage 1 Verification & Runtime Findings — Vennela (`@vennela`)

**Date:** 2026-12-05  
**Role:** Frontend Core, Centrifugo & PWA Lead  
**Branch / Base:** `vennela` synced with `origin/develop` (`8fb067a`)  
**Preview URL:** `http://localhost:4173/` (`vite preview --host 127.0.0.1 --port 4173`)

---

## 1. Stage 1 Scope & Ownership Boundaries

### Tasks Verified
1. Tested all 4 screens (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`) **online** and **offline reload** on `:4173`.
2. Verified **Centrifugo** real-time sync across tabs, **IndexedDB 500-item read (`< 50 ms`)**, Service Worker registration/control, hydration, and runtime console/network behavior.
3. Prepared runtime/SW findings handoff for Vishal & Manjunatha S and `:4173` preview readiness confirmation for Manasa.

### Zero-Conflict File Ownership
- **Owned (Safe to Edit):** `orderApi.ts`, `PosLayoutContext*`, `pages/Login/**` (in this repo: `ManagerLogin.tsx`, `useManagerLogin.ts`, `Login.config.ts`, `Login.types.ts`)
- **Locked (Not Touched):** `Header/PosHeader.tsx`, `Showcase*`, `Dashboard/**`, `PosSidebar.tsx`, `qa/**`, Sign-Off docs, and shared files outside Vennela's ownership (`App.tsx`, `bridgeClient.ts`, `apiClient.ts`, `eslint.config.js`, backend configs).

---

## 2. Verification Results Summary

| Check | Command / Environment | Result | Details |
| --- | --- | --- | --- |
| Branch Sync | `git rev-parse HEAD origin/develop origin/vennela` | **PASS** | All aligned at `8fb067a` |
| TypeScript | `pnpm.cmd --dir frontend run typecheck` | **PASS** | `0` errors (`tsc -b manager-pos/tsconfig.json --noEmit`) |
| ESLint (Source) | `pnpm.cmd --dir frontend exec eslint manager-pos/src` | **PASS** | `0` errors, `0` warnings *(see Finding #3 for `dev-dist/`)* |
| Vitest Suite | `pnpm.cmd --dir frontend run test:run --maxWorkers=1` | **PASS** | `74/74` files, `475/475` tests passed (`0` failures) |
| Production Build | `pnpm.cmd --dir frontend run build` | **PASS** | `3038` modules in `1.37s`; `dist/sw.js` + `22` precache entries (`2639.59 KiB`) |
| Infra Preflight | `node scripts/health-preflight.js` | **PASS** | `:8080` liveness & readiness `UP`; Postgres `:5433`, Redis `:6379`, Centrifugo `:8000`/`:9000` healthy |
| Service Worker (`:4173`) | Headless Chrome CDP on `http://localhost:4173/` | **PASS** | `http://localhost:4173/sw.js` `activated`, `hasController: true`, `0` SW errors |
| Hydration / JS Exceptions | Headless Chrome CDP across all 4 routes | **PASS** | `0` React hydration errors, `0` uncaught JS exceptions |
| IndexedDB 500-Item Read | Chromium `urqr-manager-pos` (`catalog` store) on `:4173` | **PASS** | **`2.4 ms`** (`< 50 ms` target); live 12-item catalog read in `0.8 ms`; `catalogStorage.test.ts` `3/3` pass |
| Centrifugo Real-Time Sync | 2 tabs (`/pos/billing` → `/pos/dashboard`) on `:5173` | **PASS** | Both tabs `"Live Sync"`; Cash order in Tab 1 pushed live toast to Tab 2 in **`896 ms`** |

---

## 3. 4-Screen Online & Offline Reload Matrix (`:4173`)

All 4 routes were tested in headless Chromium with Service Worker active (`http://localhost:4173/sw.js`) and offline simulation (`Network.emulateNetworkConditions({ offline: true })` + full page reload):

| Route | Online Load (`:4173`) | Offline Reload (`:4173`) | SW Errors | Uncaught JS / Hydration Errors | Notes |
| --- | --- | --- | --- | --- | --- |
| `/login` | Rendered (`350` chars) | Clean offline reload (`417` chars, offline banner shown) | `0` | `0` | Bridge WS `console.error` logged (see Finding #1) |
| `/pos/billing` | Rendered (`1230` chars) | Clean offline reload (`1297` chars, `"Offline — 0 orders pending sync"`) | `0` | `0` | Seeded `:8080` JWT in `localStorage` for `:4173` due to CORS (Finding #2) |
| `/pos/dashboard` | Rendered (`845` chars) | Clean offline reload (`912` chars, `"Offline — 0 orders pending sync"`) | `0` | `0` | Seeded `:8080` JWT in `localStorage` for `:4173` due to CORS (Finding #2) |
| `/pos/menu` | Rendered (`1128` chars) | Clean offline reload (`1308` chars, `"Offline — 0 orders pending sync"`) | `0` | `0` | Seeded `:8080` JWT in `localStorage` for `:4173` due to CORS (Finding #2) |

---

## 4. Runtime, SW & Lint Findings Flagged (Outside Owned Files)

Per Zero-Conflict Rules, files outside Vennela's ownership were **not** modified. These findings are flagged for **Vishal**, **Manjunatha S**, and **Prajwal B N**:

1. **URQR Bridge WebSocket Console Errors (`ws://localhost:9101/ws`) on All 4 Routes (Online & Offline):**
   - `frontend/manager-pos/src/App.tsx` (lines 20–49) and `frontend/manager-pos/src/lib/bridge/bridgeClient.ts` (lines 901–908) unconditionally attempt to connect/reconnect to `ws://localhost:9101/ws` on `localhost`—including on `/login` and when `navigator.onLine === false`—emitting `console.error("Could not connect to the local URQR Bridge ...")` / `"Could not reconnect to URQR-Bridge"` and `ERR_CONNECTION_REFUSED` / `ERR_INTERNET_DISCONNECTED` when the optional `urqr-bridge` Go daemon is not running (`go` is not installed on this local machine).
2. **Backend CORS Rejection on `:4173` → `:8080` & Offline Fetch Calls:**
   - The running `urqr-server-api-1` container has `CORS_ALLOWED_ORIGINS=http://localhost:5173` only (`backend/urqr-server/docker-compose.yaml` line 70 / `application.properties` line 56), while `frontend/manager-pos/src/lib/apiClient.ts` (line 6) defaults to `http://localhost:8080/api/v1`.
   - From `http://localhost:4173`, API calls (`/auth/login`, `/hotel`, `/realtime/token`, `/orders`, `/reports/daily-sales`) fail CORS preflight with HTTP `403` (and `useManagerLogin.ts` line 114 renders `"Account is disabled. Please contact your manager."` on any `403`).
   - Even when `VITE_API_BASE_URL=/api/v1` is set to use Vite preview's proxy, Vite forwards the browser's `Origin: http://localhost:4173` header to `:8080`, so Spring Security CORS still returns `403`.
   - While offline (`navigator.onLine === false`), `useHotelProfile.ts` (lines 17–25), `realtimeTokenApi.ts`, and `MenuManagementPage.tsx` (lines 114–124) still dispatch HTTP requests, causing `net::ERR_INTERNET_DISCONNECTED` / network errors.
3. **`pnpm lint` Fails When `dev-dist/` Exists:**
   - The `:5173` dev server (`vite.config.ts` `VitePWA({ devOptions: { enabled: true } })`) generates untracked `frontend/manager-pos/dev-dist/workbox-93f2a3fc.js`.
   - `frontend/manager-pos/eslint.config.js` (line 9) only ignores `["dist", "public/**"]`, causing `pnpm --dir frontend run lint` to fail with `10` errors and `4` warnings inside `dev-dist/workbox-93f2a3fc.js`, whereas `eslint manager-pos/src` passes with `0` errors and `0` warnings.

---

## 5. Git Status Note
- No existing tracked files were modified during Stage 1.
- No commits or pushes were performed.

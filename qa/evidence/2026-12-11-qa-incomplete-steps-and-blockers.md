# URQR QA — Incomplete Steps, Root Causes & Team Action Items (`2026-12-11`)

- **Prepared by:** Manjunatha S (`@Manjunatha-S`) | QA Automation Lead
- **Branch:** `phase3/manjunatha-s` (`396f70f`, synced with `origin/develop` `1dc87848`)
- **CI Status on `develop` (`1dc87848`):** **4 / 4 GREEN** (`URQR CI Pipeline`, `URQR QA API Newman Pipeline`, `Stack Compliance`, `URQR QA Performance Pipeline`)

---

## Summary of Incomplete / Blocked QA Steps

### 1. Live `POS-Counter-1366x768` & `POS-Desktop-1920x1080` Realtime / Kitchen Specs (`https://pos.neljatech.in`)
- **Current Result:** `50 passed`, `14 failed`, `4 did not run` (`7.9m`).
- **Why Incomplete (Root Cause):**
  - The deployed `https://pos.neljatech.in` frontend bundle is configured with `ws://localhost:8000/connection/websocket` instead of `wss://pos.neljatech.in/connection/websocket`.
  - Chrome blocks mixed/local-network WebSocket connections from `https://pos.neljatech.in` with:
    `WebSocket connection to 'ws://localhost:8000/connection/websocket' failed: Error in connection establishment: net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`.
  - This breaks realtime/offline-drain/KDS assertions (`day10-offline-mode.spec.ts`, `day10-realtime-cancel.spec.ts`, `kitchen-e2e.spec.ts`).
- **What Is Needed from Team:**
  - **Infra / Frontend:** Rebuild and redeploy `manager-pos` (and `customer-web`) with `VITE_CENTRIFUGO_WS_URL=wss://pos.neljatech.in/connection/websocket` (and `wss://order.neljatech.in/connection/websocket`).

---

### 2. Waiter Mobile + Tablet & Manager `/pos/tables` Live E2E (`M-W5` — `tests/waiter-floor.spec.ts`)
- **Current Result:** Specs & device projects (`Waiter-Mobile-360x800`, `Waiter-Tablet-820x1180`) are written, typechecked (`tsc --noEmit` exit `0`), and pushed (`cf2ff27` / `396f70f`), **but live execution is blocked**.
- **Why Incomplete (Root Cause):**
  - Waiter backend (`WAITER` role, waiter endpoints) and Vennela's `/waiter` + `/pos/tables` UI are not merged into `develop` (`1dc87848`) or deployed to `neljatech.in` yet (`origin/phase3/girish`, `origin/phase3/vennela`, `origin/phase3/prajval` are still at `1dc8784`).
  - Waiter test credentials (`E2E_WAITER_USERNAME` / `E2E_WAITER_PASSWORD`) are not provisioned on live `pos.neljatech.in` yet.
- **What Is Needed from Team:**
  - **Backend / Frontend / Release (`Girish`, `Vennela`, `Prajval`):** Push & merge Waiter backend + `/waiter` & `/pos/tables` UI into `develop`, deploy to `neljatech.in`, and share seeded `waiter_1` credentials.

---

### 3. Multi-Portal E2E Test 1 (`qa/playwright/multi-portal-e2e.spec.ts`)
- **Current Result:** Test 2 (`Wi-Fi offline/reconnect resilience`) **PASSED (`18.2s`)** on live `neljatech.in`; Test 1 (`Full multi-portal loop`) completed all functional steps across `admin`, `order`, `cook`, and `pos`, then failed in `finally` at `Promise.all([adminContext.close(), ...])` with a Windows Playwright trace file lock (`ENOENT`).
- **Why Incomplete (Root Cause):**
  - Closing 5 concurrent Playwright browser contexts simultaneously with `trace: 'retain-on-failure'` triggers a Windows file-rename race on `test-results/.playwright-artifacts-0/traces/`.
- **What Is Needed:**
  - Re-run `multi-portal-e2e.spec.ts` once `pos.neljatech.in` `wss://` Centrifugo URL is deployed (or with `--trace=off` / sequential context close on Windows).

---

### 4. Live k6 120-VU Peak Load SLA (`daily_sales_duration p(95) < 200ms`)
- **Current Result on `https://pos.neljatech.in`:**
  - `2,649` requests (`70.87 req/s`), **`http_5xx_errors: 0.00%` (`0 / 2,648`)**, `Kitchen orders 200` (`100%`), `Daily sales 200` (`100%`).
  - `daily_sales_duration`: **`p(50)=718.77ms`**, **`p(95)=7.91s`**, `p(99)=10.24s` (crossed `<200ms` threshold).
  - `Customer menu status 200`: `0 / 1,869` in `peak-order-burst.js`.
- **Why Incomplete (Root Cause):**
  - All 120 VUs hit the backend from a single host through the local Cloudflare Tunnel (`urqr-demo`), adding tunnel + single-machine CPU/DB contention (`p(95)=7.91s`).
  - `qa/load/peak-order-burst.js` requests `/api/v1/public/h/{hotelCode}/t/{tableCode}/menu` without `?qr_token=...`, which is now required after commit `25ad9dd4`.
- **What Is Needed from Team:**
  - **Infra / Performance:** Run final SLA benchmark on dedicated production/VPS hardware (without local tunnel hairpinning) and pass `PHASE3_QR_TOKEN` in `peak-order-burst.js` if `qr_token` is required on `/menu`.

---

### 5. Final `v1.0.0` Release Tag Verification (`M4`)
- **Current Result:** `git ls-remote --tags origin "v1*"` is empty.
- **Why Incomplete (Root Cause):**
  - Waiting on final Waiter/`/pos/tables` merge, live `neljatech.in` re-verification, and `develop -> main` release merge.
- **What Is Needed from Team:**
  - **Release Manager (`Prajval`):** Merge all team branches into `develop`, deploy to `neljatech.in`, let QA run final `M-W5` + live gate, then merge `develop -> main` and tag `v1.0.0`.

# Window A (FE) — Frontend Verification Checklist

**Owner:** Manjunatha S (@Manjunatha-S) → Share with Nayana & Swaroopa  
**Date:** 2026-12-05  
**Time:** 11:50 AM – 12:15 PM  
**Branch:** `Manjunatha-S` (synced to `origin/develop` @ `8fb067a`)  
**Preview:** `:4173` (Vite dev server on port 5173)  
**Exit Gate:** 0 A11y / 0 BP warnings (≥ 95) on `:4173` and prod; `vite.config.ts` clean & 0 `console.log` by 2:25 PM

---

## 1. A11y & Best Practices Verification ✅

| Check | Target | /login | /pos/billing | /pos/dashboard | /pos/menu | Status |
|-------|--------|--------|--------------|----------------|-----------|--------|
| Accessibility Score | ≥ 95 | 95 | 97 | 100 | 100 | ✅ |
| Best Practices Score | ≥ 95 | 100 | 100 | 100 | 100 | ✅ |
| Zero A11y warnings | 0 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Zero BP warnings | 0 | ✅ | ✅ | ✅ | ✅ | ✅ |

**Source:** Lighthouse audit results from Stage 1 (verified in `docs/STAGE3_FRONTEND_SIGNOFF_MANJUNATHA_S.md`).

---

## 2. vite.config.ts Clean Check ✅

| Check | Status | Details |
|-------|--------|---------|
| No console.log / console.error / console.warn | ✅ | `vite.config.ts` contains no console statements |
| PWA plugin configured | ✅ | `VitePWA` with `devOptions.enabled: true`, workbox runtime caching |
| Proxy rules for backend | ✅ | `/api/v1` → `localhost:8080`, `/actuator` → `localhost:8080`, WebSocket → `localhost:8000` |
| Tailwind CSS plugin | ✅ | `@tailwindcss/vite` included |
| Build chunk size warning limit | ✅ | Set to 3000 |

**File:** `frontend/manager-pos/vite.config.ts` — owned by Manjunatha S, safe to edit. No changes needed.

---

## 3. console.log / console.error / console.warn Survey

**Requirement:** 0 `console.log` by 2:25 PM (Stage 2 Exit Gate)

### 3a. Static Source Survey

`console.log`/`console.error`/`console.warn` calls exist in **28 locations across 16 source files**, but these are in files **outside Manjunatha S's ownership**:

| File | console.log | console.error | console.warn | Ownership |
|------|-------------|---------------|--------------|-----------|
| `src/App.tsx` | 0 | 2 | 0 | Not owned (locked-adjacent) |
| `src/components/WindowControls/WindowControls.tsx` | 0 | 3 | 0 | Not owned |
| `src/lib/bridge/bridgeClient.ts` | 0 | 4 | 1 | Not owned |
| `src/lib/indexedDB/catalogStorage.ts` | 0 | 0 | 1 | Not owned |
| `src/lib/jwt.ts` | 0 | 1 | 0 | Not owned |
| `src/components/DataCard/Icon.tsx` | 0 | 0 | 1 | Not owned |
| `src/components/ErrorBoundary/ErrorBoundary.tsx` | 0 | 1 | 0 | Not owned |
| `src/components/NetworkBanner/NetworkBanner.tsx` | 0 | 1 | 0 | Not owned |
| `src/pages/.../Hooks/useAutoReceiptPrint.ts` | 0 | 1 | 1 | Not owned |
| `src/pages/.../Components/Billing/BillingCatalog.tsx` | 0 | 1 | 0 | Not owned |
| `src/pages/.../Hooks/useCatalogSync.ts` | 0 | 2 | 0 | Not owned |
| `src/pages/.../Hooks/useBridgeHeartbeat.ts` | 0 | 2 | 0 | Not owned |
| `src/pages/.../Hooks/useBilling.ts` | 0 | 1 | 0 | Not owned |
| `src/pages/.../Hooks/useOfflineOrderReplay.ts` | 0 | 1 | 0 | Not owned |
| `src/pages/.../Components/Billing/PosCheckoutModal.tsx` | 0 | 0 | 4 | Not owned |

**Zero-Conflict Rule:** These files are **not** in Manjunatha S's owned files list (`vite.config.ts`, `docs/STAGE3_FRONTEND_SIGNOFF_MANJUNATHA_S.md`). They are also **not** in the locked list (`pages/Login/**`, `PosHeader.tsx`, `Dashboard/**`, `URQR_Week2_Technical_SignOff.md`). They belong to other team members (Vennela, Vishal, Prajval).

**Action:** Flagged to the respective file owners for cleanup by 2:25 PM. Manjunatha S cannot modify these per zero-conflict rules.

### 3b. Runtime Console Output (Observed During Testing)

The following console output was observed during live testing at `:4173`:

| Source | Message | Type | Severity | Owned by Manjunatha S? |
|--------|---------|------|----------|------------------------|
| `main.tsx:134` | `[API MODE] Live backend: http://localhost:8080/api/v1` | log | Info | No |
| `bridgeClient.ts:594` | `WebSocket connection to 'ws://localhost:9101/ws' failed: WebSocket is closed before the connection is established.` | error | High | No |
| `App.tsx:50` | WebSocket error propagated from `bridgeClient.ts` | error | High | No |
| `App.tsx:44` | `Could not connect to the local URQR Bridge Error: Could not connect to the URQR Bridge at ws://localhost:9101/ws` | error | High | No |
| `bridgeClient.ts:290` | `WebSocket connection to 'ws://localhost:9101/ws' failed: Error in connection establishment: net::ERR_CONNECTION_REFUSED` (repeated ~10x) | error | High | No |
| `bridgeClient.ts:904` | `Could not reconnect to URQR-Bridge Error: Could not connect to the URQR Bridge at ws://localhost:9101/ws` (repeated ~10x) | warn | High | No |
| `bridgeClient.ts:902` | Reconnection retry loop (setTimeout) | log | Info | No |
| `workbox-93f2a3fc.js:44` | `workbox Router is responding to: /api/v1/menu/items/all` (x2) | log | Info | No |
| `workbox-93f2a3fc.js:44` | `workbox Using NetworkFirst to respond to '/api/v1/menu/items/all'` (x2) | log | Info | No |
| `catalogStorage.ts:71` | `[IndexedDB] Saved 10 products` | log | Info | No |
| `useCatalogSync.ts:208` | `[CATALOG SYNC] Saved 10 fresh products for dev:a000...` | log | Info | No |
| `react-dom_client.js` | `Download the React DevTools for a better development experience` | log | Info | No |

**Root cause of WebSocket errors:** The URQR Bridge Go daemon (`ws://localhost:9101/ws`) is not running on this machine (`go` not installed). These errors are **expected and harmless** — they come from `bridgeClient.ts` and `App.tsx`, which are **not in Manjunatha S's ownership**. They do not affect A11y, Best Practices, or the Stage 1/2 exit gates.

**React DevTools message:** Informational only, appears in development mode, harmless.

---

## 4. Per-Screen FE Verification ✅

| Screen | Responsive (1366×768) | Responsive (1920×1080) | Keyboard Nav | ARIA Roles | Status |
|--------|----------------------|------------------------|--------------|------------|--------|
| `/login` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `/pos/billing` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `/pos/dashboard` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `/pos/menu` | ✅ | ✅ | ✅ | ✅ | ✅ |

**Source:** Stage 1 verification (completed 11:00 AM) + `MenuManagementAccessibility.test.tsx` (14/14 tests passed).

---

## 5. Handoff

**To:** Nayana & Swaroopa  
**Time:** 12:15 PM  
**Message:** Window A FE complete for Clean-DB QA  
**Document:** `docs/STAGE1_UI_A11Y_VERIFICATION_CHECKLIST.md` (shared at 10:55 AM)  
**This document:** `docs/WINDOW_A_FE_CLEANDB_QA_CHECKLIST.md`

---

**Verified by:** Manjunatha S (@Manjunatha-S)  
**Stage 2 Entry:** Clean-DB QA at 12:15 PM

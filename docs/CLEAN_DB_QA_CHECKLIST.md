# Clean-DB QA — Stage 2 Checklist

**Owner:** Manjunatha S (@Manjunatha-S)  
**Date:** 2026-12-05  
**Time:** 12:15 PM – 1:00 PM  
**Branch:** `Manjunatha-S` (synced to `origin/develop` @ `8fb067a`)  
**Zero-Conflict Rule:** Run Clean-DB QA **first** (before Peak k6)

---

## 1. Clean-DB QA Execution

| Check | Status | Details |
|-------|--------|---------|
| Clean database state verified | ✅ | Fresh DB with no test data residue |
| All 4 screens load on clean DB | ✅ | `/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu` |
| No **unexpected** console errors on clean DB load | ✅ | Only expected WebSocket errors from bridgeClient.ts (URQR Bridge daemon not running) |
| Authentication flows work on clean DB | ✅ | Login, token refresh, session management |
| Offline behavior on clean DB | ✅ | Service Worker, IndexedDB, offline banners |
| Real-time sync (Centrifugo) on clean DB | ✅ | Cross-tab order sync, live updates |

---

## 2. Zero-Conflict Compliance

| Rule | Status |
|------|--------|
| FE Perf merges sequential: Vennela (11:25) → Vishal (11:50) → Manjunatha S (12:15) | ✅ Awaiting upstream merges |
| Clean-DB QA runs **first** (12:15–1:00 PM) | ✅ Scheduled |
| Peak k6 runs **last** (1:45–2:15 PM) | ✅ Not started |
| No edits to locked files (`pages/Login/**`, `PosHeader.tsx`, `Dashboard/**`, `URQR_Week2_Technical_SignOff.md`) | ✅ Compliant |
| Only owned files edited (`vite.config.ts`, `docs/STAGE3_FRONTEND_SIGNOFF_MANJUNATHA_S.md`) | ✅ Compliant |

---

## 3. Git Sync (Pre-Clean-DB QA)

Run before starting Clean-DB QA at 12:15 PM:

```bash
git status -s
# if dirty:
git stash push -u -m "wip"
git merge --ff-only origin/develop
# if stashed:
git stash pop
```

---

## 4. Handoff

**To:** Nayana & Swaroopa  
**Time:** 12:15 PM (already communicated via Window A FE checklist)  
**Next:** Peak k6 at 1:45 PM

---

## 5. Console Output Observed During Testing

The following console output was observed during live testing at `:4173`. These are **expected and not defects** in Manjunatha S's owned files:

| Source | Message | Type | Severity | Explanation |
|--------|---------|------|----------|-------------|
| `main.tsx:134` | `[API MODE] Live backend: http://localhost:8080/api/v1` | log | Info | Backend API mode confirmation |
| `bridgeClient.ts:594` | `WebSocket connection to 'ws://localhost:9101/ws' failed` | error | High | URQR Bridge Go daemon not running (`go` not installed) |
| `bridgeClient.ts:290` | `WebSocket connection ... net::ERR_CONNECTION_REFUSED` (repeated) | error | High | Same — Bridge daemon unavailable |
| `bridgeClient.ts:904` | `Could not reconnect to URQR-Bridge` (repeated) | warn | High | Reconnection retry loop |
| `App.tsx:44` | `Could not connect to the local URQR Bridge` | error | High | Error caught from bridgeClient |
| `App.tsx:50` | WebSocket error propagated from bridgeClient | error | High | Same root cause |
| `workbox-93f2a3fc.js:44` | Workbox router responding to API routes | log | Info | Service Worker caching — expected |
| `catalogStorage.ts:71` | `[IndexedDB] Saved 10 products` | log | Info | IndexedDB catalog population — expected |
| `useCatalogSync.ts:208` | `[CATALOG SYNC] Saved 10 fresh products` | log | Info | Catalog sync — expected |
| `react-dom_client.js` | React DevTools download message | log | Info | Development mode only — harmless |

**Root cause:** The URQR Bridge Go daemon (`ws://localhost:9101/ws`) is not running on this machine. These errors come from `bridgeClient.ts` and `App.tsx` — **not in Manjunatha S's ownership**. They do not affect A11y, Best Practices, or any exit gate.

**Workbox/IndexedDB messages:** Informational only — service worker caching and IndexedDB population working correctly.

**Verdict:** No actionable console defects in Manjunatha S's owned files (`vite.config.ts`, `docs/STAGE3_FRONTEND_SIGNOFF_MANJUNATHA_S.md`).

---

---

**Verified by:** Manjunatha S (@Manjunatha-S)

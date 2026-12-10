# URQR Phase 1 (Manager POS) — 2-Day Sprint Closeout Plan (Day 13–Day 14 • `07/12/2026` – `08/12/2026`)

> **Baseline:** `develop` & `v0.2.0` (`acbc3f2`) • **Office Hours:** `10:00 AM – 5:00 PM`  
> **Target Completion:** **All Phase 1 QA, Performance, Bridge Hardening, Production Packaging & Deployment Readiness complete by `5:00 PM` on `Tue 08/12/2026`**  
> **Phase 1 Team:** **Nayana (`@Nayana`)**, **Bharath (`@Bharath`)**, **Manjunatha S (`@Manjunatha-S`)** • **Coordinator:** **Prajwal B N (`@Prajwal-BN`)**

---

## 1. Zero-Conflict File Ownership Matrix (Phase 1 Only)

| Member | Branch | Exclusive Owned Files (Safe to Edit) | Do Not Touch (Locked) |
| --- | --- | --- | --- |
| **Nayana** | `Nayana` | `qa/postman/**`, `qa/test-cases/**`, `qa/test-execution/**`, `scripts/run-newman-smoke.js`, `.github/workflows/qa-newman.yml` | `frontend/**`, `backend/**`, `tests/**`, `qa/evidence/**`, `playwright.config.ts` |
| **Bharath** | `Bharath` | `playwright.config.ts`, `tests/**`, `qa/evidence/**`, `scripts/run-k6-benchmark.js`, `backend/urqr-bridge/main.go`, `backend/urqr-bridge/printer/**`, `backend/urqr-bridge/ws/ws_test.go`, `.github/workflows/qa-performance.yml` | `frontend/**`, `backend/urqr-server/**`, `qa/postman/**`, `qa/test-execution/**` |
| **Manjunatha S** | `Manjunatha-S` | `frontend/manager-pos/vite.config.ts`, `frontend/manager-pos/src/components/Icons/**`, `frontend/manager-pos/src/lib/centrifugo/**`, `backend/urqr-server/src/main/resources/application-prod.properties`, `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md` | `backend/**/java/**`, `src/pages/**`, `qa/**`, `tests/**`, `.github/**` |
| **Prajwal B N** | `Prajwal-BN` | `docs/SPRINT2_INFRA_RUNBOOK.md`, `docs/database/**`, `docs/WEEK3_PHASE1_INDIVIDUAL_MASTER_PLAN.md` | `**/*.java`, `**/*.ts`, `**/*.tsx`, `**/*.go`, `qa/**`, `tests/**` |

---

## 2. Compressed 2-Day Execution Plan (`07/12/2026` – `08/12/2026`, `10:00 AM – 5:00 PM`)

### 2A. Nayana (`@Nayana`) — Phase 1 Functional, API & Clean-DB QA
- **Day 13 (`Mon 07/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 11:00`: Sync `Nayana` to `origin/develop` (`acbc3f2`) & verify baseline `80/80` Newman assertions pass on `:8080`.
  - `11:00 – 1:00`: Add Newman tests in `URQR_Phase1_POS_API_Collection.json` for `409` duplicate category/item/role, `INACTIVE` hotel `404`, zero-total orders, and `COOK` `403` negative auth.
  - `2:00 – 4:00`: Update `scripts/run-newman-smoke.js` / `qa-newman.yml` (preserve CI mock fallback) & run full expanded Newman suite against live `:8080` (`0` failures).
  - `4:00 – 5:00`: Commit & push `qa/postman/**` to `origin Nayana`.
- **Day 14 (`Tue 08/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 1:00`: Execute Clean-DB manual smoke on `:4173` → `:8080` (4-route offline reload, Cash/UPI/Card, Cancel, `F9` thermal reprint) after Manjunatha S's `vendor-icons` merge.
  - `2:00 – 4:00`: Cross-verify Bharath's `1366/1920` Playwright + k6 evidence & Manjunatha S's `90+` Lighthouse Perf + prod dry-run.
  - `4:00 – 5:00`: Publish final Phase 1 QA Sign-Off in `qa/test-execution/URQR_Week2_QA_SignOff_Report.md` & sync `Nayana` via `ff-only`.

### 2B. Bharath (`@Bharath`) — Phase 1 Playwright, `urqr-bridge` & k6 Load QA
- **Day 13 (`Mon 07/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 12:00`: Add `POS-Desktop-1920x1080` project in `playwright.config.ts` & add `CheckOrigin` rejection test in `backend/urqr-bridge/ws/ws_test.go`.
  - `12:00 – 1:30`: Fix `urqr-bridge` (`main.go` graceful shutdown & remove dead `webSocketHandler`, `GS V 0x00` cut, `tcp.go` deadline, `heartbeat.go` lock, remove `2.5%` GST fallback).
  - `2:30 – 4:30`: Run `go test ./...` (`100%`) & Playwright smoke/viewport on `1366x768` + `1920x1080` (`--workers=1`).
  - `4:30 – 5:00`: Commit & push `Bharath` for Day 13/14 merge.
- **Day 14 (`Tue 08/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 12:30`: Run full Phase 1 Playwright suite (`POS-Counter-1366x768` & `POS-Desktop-1920x1080`) on `:4173` after Manjunatha S's perf merge.
  - `1:30 – 3:30`: Re-run live `50-VU` k6 (`K6_LIVE_BACKEND=true k6 run qa/k6-tests/day10-centrifugo-50vu.js`): confirm `p95 < 300ms` HTTP, `< 500ms` WS, `0%` errors.
  - `3:30 – 5:00`: Commit `qa/evidence/k6-summary.*` & `playwright-summary.*`, confirm `qa-performance.yml` green, & sync `Bharath` via `ff-only`.

### 2C. Manjunatha S (`@Manjunatha-S`) — Phase 1 Post-Testing → Production & Deployment
- **Day 13 (`Mon 07/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 12:30`: Audit & tree-shake `Icons/**` (`PosIcon`, `UrqrPosIcons`, `urqrIconRegistry`) + `vite.config.ts` (`vendor-icons` `868.9 KB` → `<150 KB`), optimize 2-tab Centrifugo toast (`<500ms`) + `eventId` dedup.
  - `1:30 – 3:30`: Author `backend/urqr-server/src/main/resources/application-prod.properties` (zero default passwords, disable `/v3/api-docs` & `/swagger-ui`, require explicit `CORS_*` & `CENTRIFUGO_*`) and gate residual `console.error`/`warn` behind `DEV`.
  - `3:30 – 5:00`: Verify `lint`, `typecheck`, `build`, & `:4173` Incognito Lighthouse `>=90` Perf on `/pos/billing`; commit & push `Manjunatha-S`.
- **Day 14 (`Tue 08/12 • 10:00 AM – 5:00 PM`):**
  - `10:00 – 1:00`: Build & verify all Phase 1 production artifacts (`urqr-server` prod JAR `--spring.profiles.active=prod`, `manager-pos/dist` + TLS reverse-proxy config, `urqr-bridge` `CGO_ENABLED=0` binary, Tauri `pnpm tauri:build`).
  - `2:00 – 4:00`: Publish `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md` & run staging/prod dry-run with Prajwal B N, Nayana, and Bharath.
  - `4:00 – 5:00`: Sign off Phase 1 Production Go-Live & sync `Manjunatha-S` via `ff-only`.

### 2D. Prajwal B N (`@Prajwal-BN`) — Phase 1 & Phase 2 Coordinator
- **Day 13 (`Mon 07/12 • 10:00 AM – 5:00 PM`):** Keep Docker (`:5434`, `:6379`, `:8000`) & `:8080`/`:4173` healthy; pre-check Phase 2 `V22` on Postgres; merge Day 13 Phase 1 wave (`Manjunatha-S` perf/prod-config, `Bharath` bridge/Playwright, `Nayana` Newman) sequentially into `develop`; confirm `4/4` CI green.
- **Day 14 (`Tue 08/12 • 10:00 AM – 5:00 PM`):** Coordinate Clean-DB & live `50-VU` k6 windows; run staging/prod dry-run with Manjunatha S; merge final Day 14 Phase 1 sign-offs; confirm `4/4` CI green and sync all Phase 1 branches by `5:00 PM`.

# URQR Week 3 Collective Master Workplan — Phase 1 (Completion → Prod) & Phase 2 (Kitchen KDS)

> **Verified Baseline:** `develop` & `v0.2.0` (`acbc3f2`) • **Schedule:** **Week 3 / Day 13–Day 18 (`07/12/2026` – `12/12/2026`)** • **Target Release:** `v0.3.0` (Phase 1 Prod-Ready + Phase 2 Kitchen Complete)  
> **Overall Coordinator (Phase 1 + Phase 2 + All 10 Members):** **Prajwal B N (`@Prajwal-BN`)**

---

## 1. Zero-Conflict Architecture & Ground Rules

1. **Two Isolated Tracks Under One Coordinator:**
   - **Phase 1 (Manager POS):** **Nayana** & **Bharath** complete all remaining tests & `urqr-bridge` polish; **Manjunatha S** owns everything after testing through production hardening, packaging, and deployment readiness.
   - **Phase 2 (Kitchen Display System / KDS):** **Manasa & Vishal** (Design) → **Prajval & Girish** (Backend) → **Vennela & Swaroopa** (Frontend).
   - **Coordinator (`Prajwal B N`):** Maintains Docker/Postgres/Redis/Centrifugo, gates `V22` DB migrations, controls all merges into `develop`, keeps `4/4` CI green, and syncs all 10 branches.
2. **Non-Breaking Technical Contract:**
   - `OrderStatus` (`OPEN`, `COMPLETED`, `CANCELLED`) stays untouched so Phase 1 Billing & Dashboard never break.
   - Phase 2 adds `kitchen_status` (`QUEUED`, `PREPARING`, `READY`, `SERVED`) + `kitchen_updated_at` on `pos_order` via `V22__add_kitchen_status.sql`.
   - Phase 2 reuses `HotelStaffRole.COOK`, `OutboxWriter`, and Centrifugo (`hotel:{hotelId}:kitchen` / `orders`), and mounts cleanly at `/kitchen`.
3. **Strict File Lock Rule:** **Zero file overlap.** Never edit a file outside your assigned column in Section 2.

---

## 2. Exclusive File Ownership Matrix (Zero Overlaps Across All 10 Members)

| Member | Branch | Exclusive Owned Files (Safe to Edit) | Do Not Touch |
| --- | --- | --- | --- |
| **Prajwal B N** | `Prajwal-BN` | `docs/SPRINT2_INFRA_RUNBOOK.md`, `docs/database/**`, `docs/WEEK3_PHASE1_PHASE2_MASTER_PLAN.md` | `**/*.java`, `**/*.ts`, `**/*.tsx`, `**/*.go`, `qa/**`, `.github/**` |
| **Nayana** | `Nayana` | `qa/postman/**`, `qa/test-cases/**`, `qa/test-execution/**`, `.github/workflows/qa-newman.yml` | `frontend/**`, `backend/**`, `tests/**`, `qa/evidence/**` |
| **Bharath** | `Bharath` | `tests/**`, `playwright.config.ts`, `qa/evidence/**`, `backend/urqr-bridge/main.go`, `backend/urqr-bridge/printer/**`, `backend/urqr-bridge/ws/ws_test.go`, `.github/workflows/qa-performance.yml` | `frontend/**`, `backend/urqr-server/**`, `qa/postman/**`, `qa/test-execution/**` |
| **Manjunatha S** | `Manjunatha-S` | `frontend/manager-pos/vite.config.ts`, `frontend/manager-pos/src/components/Icons/**`, `frontend/manager-pos/src/lib/centrifugo/**`, `backend/urqr-server/src/main/resources/application-prod.properties`, `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md` | `backend/**/java/**`, `src/pages/**`, `qa/**`, `tests/**` |
| **Manasa** | `UI/UX-design` | `docs/design/kitchen/KDS_WIREFRAMES_1366_1920.md`, `docs/design/kitchen/KDS_COMPONENT_SPEC.md`, `docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md` | `frontend/**`, `backend/**`, `qa/**`, `docs/design/kitchen/icons/**` |
| **Vishal** | `Vishal` | `docs/design/kitchen/KDS_STATES_AND_FLOWS.md`, `docs/design/kitchen/icons/**` | `frontend/**`, `backend/**`, `qa/**`, `KDS_WIREFRAMES_*`, `KDS_COMPONENT_SPEC.md` |
| **Prajval** | `Prajval` | `backend/urqr-server/src/main/resources/db/migration/V22__add_kitchen_status.sql`, `SecurityConfig.java`, `CentrifugoTokenService.java`, `CentrifugoChannels.java`, `src/test/**/KitchenSecurityTest.java` | `frontend/**`, `kitchen/**`, `PosOrderService.java`, `qa/**` |
| **Girish** | `Girish` | `backend/urqr-server/src/main/java/com/nelja/urqr/kitchen/**`, `PosOrderService.java` (KDS outbox hook), `src/test/**/kitchen/**` | `frontend/**`, `V22__*.sql`, `SecurityConfig.java`, `qa/**` |
| **Vennela** | `vennela` | `frontend/packages/types/ZodSchema/kitchen.schema.ts`, `frontend/packages/types/ZodSchema/index.ts`, `AppRouter.tsx`, `ManagerLogin.tsx`, `PosSidebar.tsx`, `src/pages/Kitchen/kitchenApi.ts` | `backend/**`, `src/pages/Kitchen/Components/**`, `src/pages/Kitchen/Hooks/**`, `qa/**` |
| **Swaroopa** | `swaroopa` | `frontend/manager-pos/src/pages/Kitchen/KitchenBoardPage.tsx`, `src/pages/Kitchen/Components/**`, `src/pages/Kitchen/Hooks/**`, `src/pages/Kitchen/*.test.*` | `backend/**`, `AppRouter.tsx`, `PosSidebar.tsx`, `frontend/packages/types/**`, `qa/**` |

---

## 3. Coordinator Plan — **Prajwal B N (`@Prajwal-BN`)**

- **Infra & DB Health:** Keep Docker `postgres:18.7` (`:5434`), `redis:8.2` (`:6379`), and `centrifugo:v6` (`:8000`/`:9000`) healthy; verify `V22__add_kitchen_status.sql` on both fresh DB and `sprint2_sanitized_snapshot.sql`.
- **Merge & CI Gatekeeping:** Merge each wave sequentially into `develop` (never allow parallel conflicting PRs), verify `4/4` GitHub Actions pipelines green after every merge, and sync all 10 branches via `ff-only`.
- **Cross-Track Unblocking:** Ensure Manjunatha S's Phase 1 prod config (`application-prod.properties`) and Bharath/Nayana's Phase 1 QA gates never collide with Phase 2 Kitchen merges.

---

## 4. Phase 1 Collective Workplan (Manager POS: Testing → Production & Deployment)

### 4A. **Nayana (`@Nayana`)** — Remaining Functional, API & Clean-DB QA
1. Add Newman regression tests in `qa/postman/` for:
   - `409 CONFLICT` on duplicate menu category/item/role names
   - `404 NOT_FOUND` on updating an `INACTIVE` hotel
   - Zero-total order handling & `COOK` role negative tests (`403` on `/pay`, `/cancel`, `/reports/**`, `/users/**`)
2. Re-verify Clean-DB 4-route offline reload, Cash/UPI/Card, Cancel, and `F9` reprint on `:4173` → `:8080`.
3. Update `qa/test-execution/URQR_Week2_QA_SignOff_Report.md` with final Phase 1 QA gate results.

### 4B. **Bharath (`@Bharath`)** — Remaining Playwright, `urqr-bridge` & k6 Load QA
1. Add an explicit `1920x1080` project in `playwright.config.ts` and run the full `20/20+` Playwright suite (`screen1-login`, `screen2-billing`, `dashboard`, `menu-item-crud`, `day10-offline-mode`, `day10-realtime-cancel`) against `:4173`.
2. Finish `urqr-bridge` hardening & tests:
   - Replace `logger.Fatalf` in `main.go` with graceful `wsServer.Stop` + `httpServer.Shutdown` and remove dead `webSocketHandler`
   - Add WebSocket `CheckOrigin` rejection test in `ws/ws_test.go`
   - Fix ESC/POS cut command (`GS V 0x00`), tune `5ms` TCP write deadline, lock-guard `heartbeat.go`, and remove `2.5%` fabricated GST fallback when `rate == 0`
3. Re-run `go test ./...` + live `50-VU` k6 (`K6_LIVE_BACKEND=true`) and update `qa/evidence/k6-summary.*` & `playwright-summary.*`.

### 4C. **Manjunatha S (`@Manjunatha-S`)** — Post-Testing → Production Hardening & Deployment
1. **Performance & Realtime Gate:**
   - Tree-shake `vendor-icons` (`868.9 KB` → `<150 KB`) in `vite.config.ts` / `Icons/**` so `/pos/billing` reaches `>=90` Lighthouse Performance on `:4173`.
   - Optimize 2-tab Centrifugo UI toast latency (`896ms` → `<500ms`) + add client `eventId` dedup in `src/lib/centrifugo/`.
2. **Production Security & Config:**
   - Author `backend/urqr-server/src/main/resources/application-prod.properties`: remove dev default passwords (`NeljaTeck`, `NeljaTech2026`), disable `/v3/api-docs` & `/swagger-ui`, and require explicit `CORS_ALLOWED_ORIGINS`, `JWT_*`, and `CENTRIFUGO_*`.
3. **Production Build, Packaging & Deployment Runbook:**
   - Verify `manager-pos/dist` + reverse-proxy/TLS config, `urqr-server` prod JAR + `/actuator/health/readiness` probes, `urqr-bridge` release binary (`CGO_ENABLED=0`), and Tauri kiosk build (`pnpm tauri:build`).
   - Publish `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md` (env var matrix, SSL/HTTPS, startup order, backup & rollback).

---

## 5. Phase 2 Collective Workplan (Kitchen Display System / KDS)

### 5A. Kitchen Design — **Manasa (`@UI/UX-design`) & Vishal (`@Vishal`)**
- **Manasa:** Deliver `KDS_WIREFRAMES_1366_1920.md` & `KDS_COMPONENT_SPEC.md` (3-column `Queued` / `Preparing` / `Ready` board + `Served` drawer, `1366x768` & `1920x1080` grids, elapsed timer thresholds `0–5m` / `5–12m` / `>12m`, `48px+` touch actions, WCAG AA contrast).
- **Vishal:** Deliver `KDS_STATES_AND_FLOWS.md` & `docs/design/kitchen/icons/**` (empty, loading, offline/reconnecting, new-order audio/visual alert, mid-prep cancel warning banner, and `currentColor` SVG icons).

### 5B. Kitchen Backend — **Prajval (`@Prajval`) & Girish (`@Girish`)**
- **Prajval:**
  - `V22__add_kitchen_status.sql`: add `kitchen_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED'` and `kitchen_updated_at TIMESTAMPTZ` on `pos_order` + composite index `(hotel_id, kitchen_status, created_at)`.
  - `SecurityConfig.java` & `CentrifugoTokenService.java` / `CentrifugoChannels.java`: grant `COOK` & `MANAGER` access to `/api/v1/kitchen/**`, `/api/v1/realtime/token`, and `hotel:{hotelId}:kitchen`; block `COOK` from billing/payment/cancel/reports/users; add `KitchenSecurityTest.java`.
- **Girish:**
  - `KitchenStatus.java` (`QUEUED`, `PREPARING`, `READY`, `SERVED`), `KitchenController.java`, `KitchenService.java`: `GET /api/v1/kitchen/orders` (RLS-scoped active tickets) and `PATCH /api/v1/kitchen/orders/{id}/status` (`QUEUED → PREPARING → READY → SERVED`, returning `409` on invalid transitions or `CANCELLED` orders).
  - Hook `PosOrderService` + `OutboxWriter` to emit `KITCHEN_STATUS_CHANGED` (`order.kitchen_status_changed`) on order creation, kitchen transition, and manager cancellation; add `KitchenControllerTest` & `KitchenRlsTest`.

### 5C. Kitchen Frontend — **Vennela (`@vennela`) & Swaroopa (`@swaroopa`)**
- **Vennela:**
  - Add `KitchenStatusSchema` & `KitchenOrderTicketSchema` in `frontend/packages/types/ZodSchema/kitchen.schema.ts` and export from `index.ts`.
  - Register `/kitchen` route in `AppRouter.tsx` (`COOK` & `MANAGER`), auto-redirect `COOK` to `/kitchen` on login in `ManagerLogin.tsx`, hide non-kitchen tabs for `COOK` in `PosSidebar.tsx`, and implement `kitchenApi.ts`.
- **Swaroopa:**
  - Build `KitchenBoardPage.tsx`, ticket cards, elapsed timers, dietary/cancel badges, and `48px+` touch actions per Manasa & Vishal's specs.
  - Wire `useKitchenBoard` + `useKitchenRealtime` to Centrifugo `hotel:{hotelId}:kitchen` / `orders` events (instant arrival, mid-prep cancel alerts, optimistic UI + `409` rollback) + Vitest tests.

---

## 6. Day-by-Day Handoff & Acceptance Gates (Day 13–Day 18 • `07/12/2026` – `12/12/2026`)

| Day / Date | Phase 1: Manjunatha S, Nayana & Bharath (`Day 13–18`) | Phase 2 (Kitchen): Manasa, Vishal, Prajval, Girish, Vennela & Swaroopa (`07/12` – `12/12`) | Coordinator (`Prajwal B N`) |
| --- | --- | --- | --- |
| **Day 13**<br>`Mon 07 Dec` | **Nayana:** Add `409`/inactive-hotel/zero-total/`COOK` Newman tests.<br>**Bharath:** Add `1920x1080` Playwright project + `urqr-bridge` `main.go` graceful shutdown & `CheckOrigin` test.<br>**Manjunatha S:** Tree-shake `vendor-icons` (`868.9 KB` → `<150 KB`). | **Design:** Manasa & Vishal publish `KDS_WIREFRAMES_1366_1920.md`, `KDS_COMPONENT_SPEC.md`, `KDS_STATES_AND_FLOWS.md`, & SVG icons.<br>**Backend:** Prajval drafts `V22__add_kitchen_status.sql` + `COOK` security.<br>**Frontend:** Vennela drafts `kitchen.schema.ts` + `/kitchen` route. | Verify `V22` on Docker Postgres (`:5434`); keep `develop` `4/4` CI green. |
| **Day 14**<br>`Tue 08 Dec` | **Manjunatha S:** Merge `vendor-icons` perf (`>=90` Perf), `eventId` dedup & `application-prod.properties` (zero default passwords, disable Swagger in prod).<br>**Bharath:** Fix `GS V 0x00`, `tcp.go` deadline, `heartbeat.go` lock & `template.go` GST fallback. | **Backend:** Prajval merges `V22`, `SecurityConfig` (`COOK` rules), & `hotel:{hotelId}:kitchen` token auth.<br>**Frontend:** Vennela merges `@urqr/types` `kitchen.schema.ts`, `/kitchen` route, `COOK` login redirect, `PosSidebar` filter & `kitchenApi.ts`. | Merge Wave 1 (`Prajval` → `Vennela` → `Manjunatha S` → `Bharath`); sync all branches. |
| **Day 15**<br>`Wed 09 Dec` | **Bharath:** Run full Phase 1 Playwright (`1366x768` + `1920x1080`, `20/20+`), `urqr-bridge` `go test ./...`, and live `50-VU` k6; commit `qa/evidence/`.<br>**Manjunatha S:** Gate frontend `console.error`/`warn` behind `DEV` & verify `manager-pos/dist` + TLS reverse-proxy config. | **Backend:** Girish implements & merges `KitchenController`, `KitchenService` (`QUEUED→PREPARING→READY→SERVED`, `409` on invalid/cancelled), `PosOrderService` outbox hook, & `KitchenRlsTest`.<br>**Frontend:** Swaroopa builds `KitchenBoardPage` + ticket cards + elapsed timers. | Merge Girish's Kitchen Backend into `develop`; smoke test `:8080` + `:8000` Centrifugo. |
| **Day 16**<br>`Thu 10 Dec` | **Nayana:** Execute Clean-DB 4-route offline reload, Cash/UPI/Card/Cancel/`F9`, & full Newman suite (`80+` + new Phase 1 assertions).<br>**Manjunatha S:** Build & verify `urqr-server` prod JAR, `urqr-bridge` release binary (`CGO_ENABLED=0`), & Tauri kiosk build (`pnpm tauri:build`). | **Frontend:** Swaroopa wires `useKitchenRealtime` (`<500ms` ticket arrival, mid-prep cancel alert, `409` rollback) + Vitest suite and merges `/kitchen` UI into `develop`. | Merge Swaroopa's Kitchen Frontend into `develop`; verify `4/4` CI green. |
| **Day 17**<br>`Fri 11 Dec` | **Manjunatha S:** Publish `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md` (env matrix, SSL, probes, rollback) & verify staging/prod dry-run.<br>**Nayana & Bharath:** Sign off Phase 1 QA & Performance gates (`90+` Perf, `100` A11y, `0%` k6 errors). | **Design + QA:** Manasa runs `:4173` Incognito Lighthouse on all 5 routes (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`, `/kitchen`); Girish, Prajval, Vennela & Swaroopa fix any integration/E2E edge cases. | Run integrated Phase 1 + Phase 2 end-to-end verification (`Billing` → `Kitchen` `<500ms` & `COOK` isolation). |
| **Day 18**<br>`Sat 12 Dec` | **Phase 1 Complete & Production-Ready:** Final Phase 1 QA + Deployment Sign-Off (`Manjunatha S`, `Nayana`, `Bharath`). | **Phase 2 Complete:** All Kitchen Design, Backend & Frontend gates verified `100%` on `develop` & `:4173`/`:8080` (`Manasa`, `Vishal`, `Prajval`, `Girish`, `Vennela`, `Swaroopa`). | Confirm `4/4` CI green on `develop`, tag **`v0.3.0`**, fast-forward all 10 branches (`ff-only`), and close Week 3 Retro. |

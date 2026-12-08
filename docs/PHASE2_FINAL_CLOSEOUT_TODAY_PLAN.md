# URQR Phase 2 (Kitchen KDS) — Same-Day Final Closeout & Testing Master Plan (`Tue 08/12/2026 • 10:00 AM – 5:00 PM`)

> **Baseline:** `origin/develop` (`9d23339` • `4/4` CI Green • Backend `175/175` PASS • Frontend `80/80` / `532/532` PASS)  
> **Target Completion:** **100% of Phase 2 (Backend, Frontend, Design, QA/Newman, Playwright, Lighthouse, Live E2E & `v0.3.0` Tag) complete by `5:00 PM` Today (`Tue 08/12/2026`)**

---

## 1. Today's Synchronized Handoff Flow (Zero Wait • Zero Overlap)

| Time Window | From → To | Synchronized Deliverable |
| --- | --- | --- |
| **10:00 – 10:30 AM** | **Prajwal B N → All Team** | Merge Swaroopa's pending `0d8fc77`, confirm Docker (`:5434`, `:6379`, `:8000`) + `:8080` (`OUTBOX_ENABLED=true`) + `:4173` healthy. |
| **10:30 – 1:00 PM** | **Girish & Prajval + Vennela & Swaroopa** | **Live Integration Window:** Wire/test live `COOK` JWT login → `/kitchen`, `COOK` `403` isolation, `:8000` Centrifugo `hotel:{hotelId}:kitchen` `<500ms` 2-tab `Billing → Kitchen` + mid-prep cancel alert. |
| **1:00 – 2:30 PM** | **Vennela, Swaroopa, Girish, Prajval → Nayana & Manjunatha S** | Freeze all Phase 2 bugfixes/DTO tweaks on `develop`; greenlight full **Phase 2 QA, Newman, Playwright, k6 & Lighthouse** suite. |
| **2:30 – 4:15 PM** | **Nayana + Manjunatha S + Manasa + Vishal** | Execute live Clean-DB Kitchen E2E, expanded Kitchen Newman (`MOCK` + Live), Kitchen Playwright (`1366/1920`), 5-route `:4173` Lighthouse (`>=90` Perf, `100` A11y), and Vishal's manual KDS sign-off. |
| **4:15 – 4:45 PM** | **Prajwal B N + Prajval** | Merge Nayana `URQR_Phase2_QA_SignOff_Report.md` + Manjunatha S Playwright/Lighthouse evidence; verify `4/4` CI green on `develop`. |
| **4:45 – 5:00 PM** | **Prajwal → All Team** | Tag **`v0.3.0`** on frozen `develop` and fast-forward all member branches via `ff-only`. |

---

## 2. Zero-Conflict File Ownership Matrix (Today)

| Member | Branch | Exclusive Owned Files Today | Do Not Touch (Locked) |
| --- | --- | --- | --- |
| **Girish** | `Girish` | `backend/urqr-server/src/main/java/com/nelja/urqr/kitchen/**`, `src/test/**/kitchen/**` | `frontend/**`, `V22__*.sql`, `SecurityConfig.java`, `qa/**`, `tests/**` |
| **Prajval** | `Prajval` | `SecurityConfig.java`, `CentrifugoTokenService.java`, `RealtimeTokenController.java`, `KitchenSecurityTest.java`, `v0.3.0` tag | `frontend/**`, `kitchen/**`, `qa/**`, `tests/**` |
| **Vennela** | `vennela` | `packages/types/ZodSchema/kitchen.schema.ts`, `AppRouter.tsx`, `ManagerLogin.tsx`, `PosSidebar.tsx`, `src/pages/Kitchen/kitchenApi.ts`, `kitchenRoleIsolation.test.tsx` | `backend/**`, `KitchenBoardPage.tsx`, `Components/**`, `Hooks/**`, `qa/**`, `tests/**` |
| **Swaroopa** | `swaroopa` | `src/pages/Kitchen/KitchenBoardPage.tsx`, `Components/**`, `Hooks/**`, `src/pages/Kitchen/*.test.*` | `backend/**`, `AppRouter.tsx`, `kitchenApi.ts`, `qa/**`, `tests/**` |
| **Manjunatha S** | `Manjunatha-S` | `docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md`, `docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md`, `tests/kitchen*.spec.ts`, `qa/evidence/playwright-summary.*` | `backend/**`, `frontend/manager-pos/src/**`, `qa/postman/**`, `qa/test-execution/**` |
| **Nayana** | `Nayana` | `qa/postman/URQR_Phase1_POS_API_Collection.json` (or Phase 2 kitchen assertions), `scripts/run-newman-smoke.js`, `qa/test-execution/URQR_Phase2_QA_SignOff_Report.md` | `frontend/**`, `backend/**`, `tests/**`, `qa/evidence/playwright-*` |
| **Manasa** | `UI/UX-design` | `docs/kitchen_display_frontend_specification.md` (final parity notes only) | `frontend/**`, `backend/**`, `qa/**`, `tests/**` |
| **Vishal** | *(No System)* | Physical Manual KDS Acceptance Checklist (zero laptop/Git/IDE work) | **Zero system/file edits** |
| **Prajwal B N** | `Prajwal-BN` | `docs/PHASE2_FINAL_CLOSEOUT_TODAY_PLAN.md`, branch merges, `develop` CI watch | `**/*.java`, `**/*.ts`, `**/*.tsx`, `qa/**`, `tests/**` |

---

## 3. Detailed Member Tasks Today (`10:00 AM – 5:00 PM`)

### Backend Team (`Prajval` + `Girish`)
- **Girish (`@Girish`):**
  - **10:00 – 1:00 PM:** Sync `Girish` to `9d23339`. Pair with Swaroopa & Vennela on live `:8080` + `:8000`: verify `outbox_events` relays `KITCHEN_STATUS_CHANGED` (`order.kitchen_status_changed`) as `DELIVERED` with `0` errors; confirm `KitchenOrderItemDto` optional fields (`id` / `notes` / `addons`) if needed; fix any concurrency/`409` mid-prep cancel edge cases.
  - **1:00 – 2:30 PM:** Run `.\mvnw.cmd -B test -DforkCount=0` (`0` failures) and push any final fix to `origin Girish`.
  - **4:45 – 5:00 PM:** Fast-forward `Girish` to `v0.3.0`.
- **Prajval (`@Prajval`):**
  - **10:00 – 1:00 PM:** Sync `Prajval` to `9d23339`. Verify live `COOK` Centrifugo token on `:8080` + `:8000` subscribes **only** to `hotel:{hotelId}:kitchen` (never `orders`/`catalog`).
  - **1:00 – 2:30 PM:** Run full `.\mvnw.cmd -B verify -DforkCount=0` (`ModularityTests`, `KitchenSecurityTest`, `UrqrServerApplicationTests`, `RlsAndAtomicityIntegrationTest`).
  - **4:15 – 5:00 PM:** Confirm `4/4` CI green on frozen `develop`, tag **`v0.3.0`**, and push tag.

### Frontend Team (`Vennela` + `Swaroopa`)
- **Vennela (`@vennela`):**
  - **10:00 – 1:00 PM:** Sync `vennela` to `9d23339`. Test live `COOK` JWT login → `/kitchen` redirect against `:8080` + `:4173`, verify `COOK` receives `403`/redirect on `/pos/billing`, `/pos/dashboard`, `/pos/menu`, and verify `MANAGER` switches across all 4 routes cleanly.
  - **1:00 – 2:30 PM:** Fix any routing/schema/`kitchenApi` edge cases, confirm `pnpm lint`, `typecheck`, `test:run --maxWorkers=1`, `build` pass (`0` errors), and push `vennela`.
  - **4:45 – 5:00 PM:** Fast-forward `vennela` to `v0.3.0`.
- **Swaroopa (`@swaroopa`):**
  - **10:00 – 1:00 PM:** Sync `swaroopa` to `develop` (after `0d8fc77` merges). Test live 2-tab `Billing → Kitchen (<500ms)` WebSocket delivery on `:8080` + `:8000` + `:4173`, `QUEUED→PREPARING→READY→SERVED`, and live mid-prep `CANCELLED` alert banner.
  - **1:00 – 2:30 PM:** Fix any visual/A11y/edge-case items from live integration or Manasa/Vishal review, confirm `lint`/`typecheck`/`vitest`/`build` pass, and push `swaroopa`.
  - **4:45 – 5:00 PM:** Fast-forward `swaroopa` to `v0.3.0`.

### Testing & Release QA Team (`Nayana` + `Manjunatha S`)
- **Nayana (`@Nayana`):**
  - **10:00 – 1:00 PM:** Sync `Nayana` to `9d23339`; expand `URQR_Phase1_POS_API_Collection.json` + `scripts/run-newman-smoke.js` (`MOCK` + Live) with Phase 2 Kitchen API tests (`GET /api/v1/kitchen/orders`, `PATCH .../status`, `409` invalid/cancelled transition, `COOK` `403` vs `200`).
  - **2:00 – 4:15 PM:** On frozen Clean-DB `:5434` + `:8080` + `:4173`, execute full Phase 2 Kitchen functional/E2E smoke (`COOK` login, `Billing → Kitchen` live arrival, transitions, mid-prep cancel alert), run `node scripts/run-newman-smoke.js` (`0` failures in both `MOCK` and Live), write `qa/test-execution/URQR_Phase2_QA_SignOff_Report.md`, and push `origin Nayana`.
- **Manjunatha S (`@Manjunatha-S`):**
  - **10:00 – 1:00 PM:** Sync `Manjunatha-S` to `9d23339`; author `tests/kitchen-e2e.spec.ts` covering `/kitchen` board load, `COOK` login redirect, `COOK` route isolation, and `1366x768` / `1920x1080` zero horizontal overflow.
  - **2:00 – 4:15 PM:** Run Playwright across `POS-Counter-1366x768` & `POS-Desktop-1920x1080` (`--workers=1`), run `:4173` Incognito Lighthouse across all **5 routes** (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`, `/kitchen` — `>=90` Perf, `100` A11y, `>=95` BP), verify `prod`-profile `:8080` + `:8000` health with Phase 2 enabled, update `docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md` & `qa/evidence/playwright-summary.*`, and push `origin Manjunatha-S`.

### Design & Acceptance (`Manasa` + `Vishal`) & Coordinator (`Prajwal B N`)
- **Manasa (`@UI/UX-design`):** `2:00 – 4:00 PM` — Inspect live `:4173/kitchen` at `1366x768` & `1920x1080` against `kitchen_display_frontend_specification.md` and sign off UI parity.
- **Vishal (`@Vishal` — Zero System Work):** `2:00 – 4:00 PM` — Manually test `/kitchen` on test screen (`New orders`/`Preparing`/`Ready to Pickup`, `2x` qty + add-ons readability, `48px+` buttons, mid-prep cancel alert, `Billing → Kitchen` flow) and hand physical Phase 2 Sign-Off to Prajwal B N.
- **Prajwal B N (`@Prajwal-BN`):** Start Docker + `:8080` + `:4173`, merge Swaroopa `0d8fc77` (`10:00 AM`), merge afternoon fix wave (`2:30 PM`), merge Nayana + Manjunatha S QA wave (`4:15 PM`), confirm `4/4` CI green + `v0.3.0` tag (`4:45 PM`), and sync all branches (`5:00 PM`).

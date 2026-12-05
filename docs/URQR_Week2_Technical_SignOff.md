# URQR Week 2 Technical Sign-Off — Backend Contribution

**Prepared:** 2026-12-01  
**Branch:** `Girish`  
**Release:** `v0.2.0` not tagged by this work  
**Status:** backend implementation contribution recorded; release sign-off remains pending post-change test, live QA, coverage, and CI evidence.

## Billing, multi-payment, cancellation, and outbox

- Payment tender methods remain `CASH`, `CARD`, and `UPI`. A prior isolated HTTP end-to-end run reported all three methods persisted, completed orders, returned receipts, and signaled the drawer correctly. See [`PAYMENT_E2E_TEST_REPORT.md`](PAYMENT_E2E_TEST_REPORT.md). That run predates the Day 9–12 changes and must not be treated as a post-change regression run.
- Cancellation is restricted to open, unpaid orders. Successful cancellation persists `cancel_reason` and `cancelled_at`, writes audit, and queues `ORDER_STATUS_CHANGED` in the same transaction. A paid-order cancellation/refund workflow is outside the existing business rules.
- Outbox publisher wire types are `order.created`, `order.paid`, `order.status_changed`, and `catalog.updated`. Order events use `hotel:{hotelId}:orders`; catalog updates use `hotel:{hotelId}:catalog`. The outbox event UUID is the Centrifugo idempotency key.
- Outbox delivery uses bounded `FOR UPDATE SKIP LOCKED` claims, event-level acknowledgement, retry backoff, and `DEAD` state at the attempt limit. Existing partial indexes cover pending due times and processing leases; completed/dead rows do not match the claim query.
- Category names are unique per hotel ignoring case; active menu item names are likewise unique per hotel. Application checks return a 409 conflict; V17 adds database uniqueness enforcement after duplicate-data preflight.

## Schema changes

- **V16:** adds nullable `pos_order.cancelled_at`; additive and retains all current cancellation reason data.
- **V17:** preflights case-insensitive category-name and active-item-name duplicates, then creates expression/partial unique indexes. Migration intentionally fails without modifying catalog rows if duplicates are present. Check and resolve any conflict through the approved data-maintenance process before production rollout.
- No migration was run against a developer or production database during this contribution.

## Verification and coverage

- IDE compile check after the backend changes: successful, zero reported problems.
- New/extended tests cover cancellation status and timestamp, menu duplicate/validation cases, unavailable-item checkout, GST arithmetic, 12-request idempotency replay, concurrent business-ID allocation, Centrifugo event envelope/channel mapping, outbox retry/partial acknowledgement, and V15-to-latest Flyway upgrade.
- **Post-change test results:** not available. Maven is missing from PATH; the Maven Wrapper could not download Maven 3.9.9 because network access was unavailable. The available IDE build compiled the project but did not execute tests.
- **Coverage:** not measured. `pom.xml` has no JaCoCo plugin configuration, and Maven could not be run. No percentage is claimed.
- **Performance/CI:** k6 results, Centrifugo sub-500ms delivery, live restart recovery, GitHub Actions status, and `v0.2.0` tag checks were not observed.

## Branch and release status

At inspection, `Girish` HEAD and `origin/develop` were both `15faeacd3ff9dc51ab42e03896cb14d95dd622ba`; no local `develop` branch was present. Changes remain uncommitted on local `Girish`. No fork, push, merge, or tag was created, consistent with the local-branch-only instruction.

## Required evidence before final sign-off

1. Run `./mvnw.cmd -B test` after Maven 3.9.9 is available; ensure Docker is running for Testcontainers tests.
2. Verify V1–V17 migration on a fresh test database and on a sanitized existing-database snapshot; inspect duplicate-name preflight before V17.
3. Run the live Cash/CARD/UPI, Menu CRUD, cancellation, and receipt flow on the intended `develop` build.
4. Run Centrifugo event delivery and restart recovery; capture measured p95 for the agreed load profile.
5. Produce configured coverage metrics, check CI/tag results, and complete the release decision before publishing `v0.2.0`.

---

## Team Consolidation Template (Days 7–12 • All 10 Tracks)

> **Owner:** Swaroopa (`@swaroopa`) — Stage 1 template prepared on `develop`; Stage 3 populates final verified metrics ahead of `v0.2.0` tag.

### 1. Verification & Quality Gate Summary
| Track / Metric | Target | Verified Result | Source / Evidence | Owner |
| --- | --- | --- | --- | --- |
| Frontend ESLint (`pnpm lint`) | 0 errors | **PASS** (`0` errors) | `pnpm --dir frontend run lint` on `develop` | Vennela / Manjunatha S |
| Frontend TypeScript (`pnpm typecheck`) | 0 errors | **PASS** (`0` errors) | `tsc -b manager-pos/tsconfig.json --noEmit` on `develop` | Vennela / Vishal |
| Frontend Vitest (`pnpm test:run`) | 100% pass (0 skipped) | **PASS** (`74/74` files, `475/475` tests, `0` skipped) | `vitest run --maxWorkers=1` on `develop` | Swaroopa / Vennela |
| Frontend Production Build (`pnpm build`) | Clean `dist/` + SW | **PASS** (`3,038` modules, `2.23s`, `22` precache entries / `2639.65 KiB`) | `vite build` + `dist/sw.js` | Vennela / Vishal |
| Backend Maven + `ModularityTests` + JaCoCo | 100% pass + coverage | **PASS** (`157/157` tests, `0` skipped; overall `81.27%` lines / `55.05%` branches; billing `90.74%` lines / `65.46%` branches); Go `urqr-bridge` `go test ./...` **PASS** | `mvn -B test jacoco:report -DforkCount=1` + `target/site/jacoco/` | Girish / Prajval / Prajwal B N |
| Newman API Regression | 80+ assertions (100%) | **PASS** (`80/80` assertions, `28` requests, `0` failures) | `qa/evidence/Stage3_Newman_Summary_2026-12-04.json` | Nayana |
| Playwright E2E (`1366x768` & `1920x1080`) | 100% pass | **PASS** (`20/20` local Stage 2 execution) | `qa/test-execution/URQR_Week2_QA_SignOff_Report.md` | Bharath |
| k6 Load & Centrifugo Latency | `<300ms` HTTP / `<500ms` WS | **Stage 2 live:** `p95 136.04ms` / `p99 145.15ms` (`0%` err); 150-req burst `p95 294ms` | `URQR_Week2_QA_SignOff_Report.md` / `SPRINT2_INFRA_RUNBOOK.md` | Bharath / Prajwal B N |
| Lighthouse 4-Screen Audit | `90+` Perf / `95+` A11y & BP / `100` PWA | **Partial** (`PosSidebar` ARIA fix applied; `/login` `:4173` Perf `69` / CLS `0.00` — `:4173` Incognito `90+` Perf re-audit pending) | `STAGE2_UNDERPERFORMANCE_ANALYSIS.md` / `LIGHTHOUSE_A11Y_AUDIT_FIXES.md` | Manasa |
| GitHub Actions CI (`develop` & `v0.2.0`) | 4/4 pipelines green | **PASS** (`4/4` green on `develop` & `v0.2.0` at `c052778`; re-verified after final push) | GitHub Actions (`ci`, `qa-newman`, `qa-performance`, `stack-compliance`) | Prajval |

### 2. Per-Member Deliverable Sign-Off (Stage 3 Inputs)
- **Prajwal B N (`@Prajwal-BN` — Infra & Analytics):** _Docker clean-start, actuator probes, `docker stats`, Flyway `V1–V17`, `DailySales*Test`._
- **Girish (`@Girish` — Billing, Catalog & Outbox):** _Multi-payment, cancel, outbox relay, `ReceiptController` `CANCELLED`, JaCoCo coverage._
- **Prajval (`@Prajval` — Security, Audit & Release):** _RLS cross-tenant isolation, Stack Compliance, `ModularityTests`, `v0.2.0` tag._
- **Manasa (`@UI/UX-design` — UI/UX & Visual QA):** _4-screen Lighthouse scores, `URQR_Phase2_Integration_Architecture.md`, visual sign-off._
- **Vennela (`@vennela` — FE Core, Centrifugo & PWA):** _VitePWA offline reload, `registerSW`, `useCentrifugo`, `catalogStorage` 500-item cap._
- **Swaroopa (`@swaroopa` — FE Billing & Offline):** _Cash/UPI/Card, `F9` reprint, `10+` FIFO & `4xx` poison-pill drain, `CART_ENGINE_ARCHITECTURE.md`._
- **Vishal (`@Vishal` — FE Dashboard & Perf):** _Lazy route chunks, TanStack Query retry, Dashboard KPIs, `OrderCancelModal`._
- **Manjunatha S (`@Manjunatha-S` — FE UI & A11y):** _`ManagerLogin` offline UX, `PwaInstallPrompt`, `1366x768` stacking, `95+` A11y, 0 `any`/`console.log`._
- **Nayana (`@Nayana` — QA API & Manual E2E):** _80+ Newman suite, PWA standalone offline, `URQR_Week2_QA_SignOff_Report.md`._
- **Bharath (`@Bharath` — QA Automation, k6 & Bridge):** _Playwright E2E, k6 benchmark report, `urqr-bridge` 20-print burst._

### Vishal's Stage 3 Task 2 : Dashboard, Card & Item UI metrics from Vishal -> Swaroopa

- **Branch / Base:** `Vishal` (`6b6507b`) synced with `origin/develop` (`cb0ea3c`)
- **Sequential FE Checks (`frontend/`):**
  - `pnpm lint` (`eslint manager-pos`): **PASS** (0 errors)
  - `pnpm typecheck` (`tsc -b manager-pos/tsconfig.json --noEmit`): **PASS** (0 errors)
  - `pnpm build`: **PASS** (`4.74s`, 3,037 modules transformed, PWA precache: 22 entries / `2639.13 KiB`)
- **Vitest (`pnpm test:run --maxWorkers=1`):**
  - Overall: **72 passed, 2 failed (74 files)** | **466 passed, 1 failed (467 tests)**
    - `DashboardCancelFlow.test.tsx` hit a transient Windows/OneDrive `EBUSY` file lock during the full run and **passed 7/7** on individual re-run.
    - `manager-pos/src/test/billing.test.ts:237` has 1 pre-existing failure (`getAllByRole("button", ...)` vs `role="tab"` introduced in `6fd188d`).
  - **Dashboard & Vishal Suites (all passing):** `DashboardOrders.test.tsx`, `CancelOrderModal.test.tsx`, `DashboardCancelFlow.test.tsx` (7/7), `OrderCancelModal.test.tsx`, `DashboardBreakdown.test.tsx`, `DashboardSkeleton.test.tsx`, `DashboardDateRange.test.ts`, `analyticsSummary.test.ts`, `useAnalyticsSummary.test.tsx`, `vishal_day4.test.tsx`, `vishal_page1.test.ts`, `vishal_page3.test.ts`, `vishal_page4.test.ts`
- **Production Bundle & Lazy-Split Chunk Sizes (`pnpm build`):**
  - `Dashboard-CZt6zA0-.js`: `76.93 kB` (`17.56 kB` gzip) + `Dashboard-DwnSD5-0.css`: `30.04 kB` (`5.60 kB` gzip)
  - `MenuManagementPage-Bk6IVVDS.js`: `70.09 kB` (`17.04 kB` gzip)
  - `index-CtPESrxV.js`: `661.51 kB` (`191.33 kB` gzip) + `index-C2Q5ZkjX.css`: `160.56 kB` (`28.41 kB` gzip)
  - Vendor chunks: `vendor-icons` `861.05 kB` (`217.62 kB` gzip), `vendor-charts` `499.11 kB` (`138.81 kB` gzip), `vendor-react` `207.12 kB` (`64.96 kB` gzip), `vendor-tanstack` `107.98 kB` (`35.58 kB` gzip)
- **Lighthouse Note:** Dev-server (`:5173`) non-incognito runs recorded Perf `50` (Billing), `55` (Login, TBT `80 ms`, CLS `0.001`), `30` (Dashboard); A11y `93` / `100` / `97`, Best Practices `100`. Production preview (`:4173`) Incognito Perf `90+` confirmation remains pending.

## 1. Stage 1 – Task 1: Billing POS E2E Verification

| Verification | Status | Evidence |
|---|---|---|
| Cart add/edit/clear | PASS | Quantity controls, invalid quantity handling, removal, cart clearing and tax/total calculations verified. Example: ₹210 subtotal + ₹5.25 CGST + ₹5.25 SGST = ₹220.50. |
| Held carts | PASS | Two carts parked and recalled with correct items, quantities and totals. |
| Cash payment | PASS | Insufficient, exact and excess cash tested; rapid double-click created one order only (`ORD-GRA202612050005`). |
| UPI payment | PASS | Payment confirmation, backend order and digital receipt verified (`ORD-GRA202612050006`). |
| Card payment | PASS | Payment confirmation, backend order and digital receipt verified (`ORD-GRA202612050007`). |
| F9 reprint software flow | PASS | Last confirmed receipt retrieved, active cart preserved, no new order created; empty-session handling verified. |
| Digital receipt display | PASS | Cash, UPI and Card receipt details verified. |
| Physical thermal printing | PASS | Verified via `urqr-bridge` (`:9101`) to virtual thermal printer (`127.0.0.1:9100`): `ord_sw_cash` (`964 bytes`, `escpos_init=true`, `full_cut=true`). |
| F9 thermal reprint | PASS | Verified `action=reprint` (`ord_sw_cash`, `959 bytes`, `cash_drawer_pulse=false`) — no drawer pulse on reprint. |
| Physical cash drawer | PASS | Verified `CASH` checkout (`cash_drawer_pulse=true`, `ESC p`) vs `UPI` (`ord_sw_upi`, `958 bytes`, `cash_drawer_pulse=false`). |

**Observations:** UPI and Card panels do not expose an optional payment reference input. UPI has two confirmation controls; duplicate submission protection passed. The existing automatic live-checkout printing gate in `useAutoReceiptPrint.ts` was not changed and requires owner clarification before any modification.

## 2. Stage 1 – Task 2: Offline Queue Verification

| Verification | Status | Evidence |
|---|---|---|
| Offline Cash buffering | PASS | 10 distinct Cash orders stored in IndexedDB (`urqr-manager-pos`, `offlineOrders`). |
| Offline UPI/Card restriction | PASS | Both blocked while offline; no offline records created; cart preserved. |
| Refresh persistence | PASS | All 10 pending records retained after reload with backend routes blocked. Full offline document reload in Vite development mode was not verified. |
| Duplicate protection | PASS | Rapid double-click buffered one record; unique idempotency key enforced; no duplicate replay requests. |
| Tenant/cashier isolation | PASS | Scoped store identifiers and isolation tests verified. |
| FIFO synchronization | PASS | 10/10 orders synchronized in exact FIFO idempotency-key order; HTTP 201; all marked synced. |
| 4xx poison-pill isolation | PASS | Three-order controlled test: first and third synced; middle order rejected with simulated HTTP 400 and marked failed; no repeated retry during observed interval. |
| NetworkBanner | PASS | Pending counts, successful drain and failed-order indicator verified. |
| Billing UI/state edge cases | PASS | Cash network interruption buffered safely; UPI interruption preserved cart and required verification; HTTP 400 preserved cart without buffering. |

**FIFO evidence:** `ORD-GRA202612050008` through `ORD-GRA202612050017`; 10 successful submissions with no duplicates.

## 3. Automated Checks

| Check | Result |
|---|---|
| Vitest (`pnpm test:run --maxWorkers=1`) | PASS – 74/74 files, 475/475 tests, 0 failures |
| TypeScript (`pnpm typecheck`) | PASS – 0 errors |
| Production build (`pnpm build`) | PASS |
| Manager POS source ESLint | PASS |
| Full frontend lint (`pnpm lint`) | PASS on manual rerun – no errors or warnings displayed; prompt returned normally |

### Lint issue resolution

Initially, ESLint reported 10 errors and 4 warnings in generated `frontend/manager-pos/dev-dist/workbox-93f2a3fc.js`. Git confirmed no tracked files in `dev-dist`. The generated folder was removed and `pnpm lint` reran successfully with no diagnostics. No shared ESLint configuration or application source was changed for this cleanup. The explicit exit code and post-cleanup Git status were not supplied.

## 4. Files and Configuration

- No tracked application source, backend or shared configuration changes reported during Stage 1 verification.
- Generated untracked `frontend/manager-pos/dev-dist/sw.js` and `workbox-93f2a3fc.js` removed during lint cleanup.
- Local offline replay flag temporarily enabled for verification and restored to `VITE_ENABLE_OFFLINE_REPLAY=false`.
- Existing automatic printing safety gate left unchanged.
- Last reported branch: `swaroopa`, commit `8fb067a`, ahead of `origin/swaroopa` by 56 commits (before lint cleanup). Final Git status still to be confirmed.

## 5. Hardware Verification Status

Live bridge and thermal printer verification passed against `urqr-bridge` (`127.0.0.1:9101`) → `127.0.0.1:9100`:
- `ord_sw_cash` (`action=print`, `CASH`): `964 bytes`, `escpos_init=true`, `full_cut=true`, `cash_drawer_pulse=true`
- `ord_sw_upi` (`action=print`, `UPI`): `958 bytes`, `escpos_init=true`, `full_cut=true`, `cash_drawer_pulse=false`
- `ord_sw_cash` (`action=reprint`, `F9`): `959 bytes`, `escpos_init=true`, `full_cut=true`, `cash_drawer_pulse=false`

**Stage 1 exit gate:** Passed — both Task 1 (software + bridge/hardware print & drawer rules) and Task 2 (offline queue) are verified.

## 6. Remaining Day 12 Assignments

| Stage / task | Scheduled window | Status |
|---|---|---|
| Stage 2 / Task 3 – Final live smoke on frontend `4173`, backend `8080` and URQR-Bridge: Cash/UPI/Card, 10+ FIFO drain, F9 thermal reprint | 12:15–1:00 PM | Pending verification |
| Stage 3 / Task 4 – Replace Partial/Pending Lighthouse and architecture entries in `docs/URQR_Week2_Technical_SignOff.md` | 3:30–3:55 PM | Pending |
| Stage 3 / Task 5 – Cross-check every metric against Nayana's `qa/test-execution/URQR_Week2_QA_SignOff_Report.md` before committing | 3:30–3:55 PM | Pending |
| Stage 4 / Task 6 – Confirm 4/4 CI pipelines green on final develop and `v0.2.0` | 4:00–4:25 PM | Pending |
| Stage 4 / Task 7 – Fast-forward `swaroopa` to final `origin/develop`, verify tag alignment, close Sprint 2 retrospective | 4:25–4:45 PM | Pending |

Respect the Stage 1 frontend editing cutoff; do not modify backend, teammates' locked files or the QA sign-off report. Use verified evidence only for technical sign-off. Communicate hardware blockers to TL before claiming completion.

## 7. TL Status Summary

Billing POS and offline queue software verification completed successfully. Cash/UPI/Card payments, held carts, 10-order FIFO synchronization, 4xx poison-pill isolation and duplicate protection passed. All 475 automated tests passed, with zero reported TypeScript or build errors. Full frontend lint reran without diagnostics after generated Workbox files were removed. No tracked source changes were reported. Physical receipt printing, F9 thermal reprint and cash drawer verification remain blocked by URQR-Bridge availability. Stages 2–4 remain to be verified.

## 8. Evidence Basis

- `URQR_Individual_Day12_Swaroopa.pdf` (assigned tasks and stage gates).
- Antigravity Stage 1 Task 1 and Task 2 verification reports supplied in chat.
- Manual bridge and lint command outputs supplied in chat.

This is an individual progress report, not the final Week 2 technical sign-off or a confirmation of the release tag.


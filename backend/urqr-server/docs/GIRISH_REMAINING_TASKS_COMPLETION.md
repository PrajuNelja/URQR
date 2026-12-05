# Girish — Day 12 Backend Completion Record

**Task brief:** [URQR_Individual_Day12_Girish.pdf](URQR_Individual_Day12_Girish.pdf)  
**Recorded:** 2026-12-05  
**Repository target:** `Girish` / `origin/develop` / `v0.2.0` at `8fb067a`

The brief lists this Markdown file as the only file Girish may edit. No backend production or test source files were changed.

## Stage 1 — Live billing, menu, and outbox checks

**Status: complete on live `:8080` + Docker Centrifugo/Postgres.**

- `/actuator/health` and `/actuator/health/readiness` returned `UP`; the supplied manager login succeeded.
- CASH, UPI, and CARD payment requests each returned a `PAID` order state, and each paid order's receipt lookup returned HTTP 200 with `COMPLETED` status.
- **CANCELLED receipt check (verified):** Unpaid orders have no `Receipt` row until payment (so `GET /api/v1/orders/{orderId}/receipt` returns `404` for unpaid cancellations while `/orders/{id}` and `/bill` show `CANCELLED`). For a paid order (`GRA202612050004`, `CASH` `63.00`, receipt `RPTGRA20261205003`), cancelling with `refundConfirmed: true` returned `status: CANCELLED` / `refundStatus: REFUNDED`, and `GET /api/v1/orders/GRA202612050004/receipt` returned **HTTP 200** with `orderStatus: CANCELLED`, `refundStatus: REFUNDED`, `refundedAmount: 63.00`.
- Menu category and item create/read/update checks passed. Posting the duplicate active item returned 409. The test item and category were deleted with HTTP 204, and a follow-up list check found no `D12-LIVE` test menu records.
- **Live outbox delivery (verified):** With `app.outbox.enabled=true` and Centrifugo keys configured, PostgreSQL `outbox_events` confirmed **`DELIVERED`** state across all event types (`CATALOG_UPDATED`: 6, `ORDER_CREATED`: 32, `ORDER_PAID`: 26, `ORDER_STATUS_CHANGED`: 3, `PAYMENT_RECORDED`: 1; 0 pending/dead).
- Login values are intentionally omitted from this report.

## Stage 2 — Clean-DB QA and peak-load log watch

**Status: not run; the scheduled QA/k6 sessions and their logs were unavailable.**

The live API check does not substitute for monitoring Nayana's clean-DB QA and Bharath's k6 run. HTTP 500s, stack traces, and secret leakage during those windows were not checked.

## Stage 3 — Migrations, regression suite, and evidence record

**Automated backend evidence from the prior run:**

- On `develop` commit `3d3939c`, the full Maven suite passed: **157 tests, 0 failures, 0 errors, 0 skipped**. Billing integration covered startup/login, catalog, payments, cancellation, receipts, and outbox flows.
- A fresh PostgreSQL Testcontainers database validated and applied Flyway V1–V21. A V15 upgrade fixture validated the chain and applied V16–V21, including V17's duplicate-name guard. No migration validation or checksum errors were reported.
- Billing JaCoCo coverage was **90.74% lines** (745/821) and **65.46% branches** (235/359). The generated report is [target/site/jacoco/index.html](../target/site/jacoco/index.html).
- The billing source scan found no `System.out` or `log.debug` matches.
- The checked backend source and test files are unchanged between `3d3939c` and the current release commit `8fb067a`; the intervening backend changes are documentation only.
- The task's Maven wrapper command could not download Maven because network access is unavailable. Running the cached Maven 3.9.11 executable also stopped before tests: its default sandbox local repository was not accessible. The results above are from the earlier successful Maven 3.9.11 / JDK 21.0.6 run; this shell did not produce a new test run.

**Sanitized snapshot check remains open.** The task-required sanitized database dump and hotel ID were not supplied. The provided login details do not replace that input. `src/main/resources/db/dev-seed.sql` is an opt-in seed that requires an existing hotel ID; it is not a complete database snapshot. Therefore V1–V21 were not run against Prajwal's specific snapshot, and its seeded menu/login contents were not independently verified.

## Stage 4 — CI, release tag, and branch sync

- The local `Girish` `HEAD`, local `origin/develop`, and local `v0.2.0` tag all resolve to `8fb067a`. The requested local branch equality is already satisfied. The local `origin/Girish` tracking ref is 21 commits behind; no push or branch operation was performed, and the hosted refs could not be rechecked over the network.
- The supplied task brief labels `v0.2.0` as **4/4 CI green**, and local history contains commit `74749e4` titled `4/4 Github Action Pipeline Green`. Live GitHub Actions could not be independently checked because this environment could not connect to GitHub.
- Sprint 2 retrospective attendance and sign-off were not confirmed in this session. No team message was sent; no connected messaging destination was available.

## Files and remaining inputs

- This completion record is the only repository file updated for this Day 12 pass. The task PDF and all source, frontend, QA, workflow, and sign-off files remain untouched.
- To close the remaining Stage 2–4 evidence gaps, provide the sanitized database snapshot and its hotel ID (if the optional seed is required), plus the Stage 2 clean-DB QA and peak `k6` logs.

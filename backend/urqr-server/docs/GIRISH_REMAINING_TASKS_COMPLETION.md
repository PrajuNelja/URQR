# Girish — Day 12 Backend Completion Record

**Task brief:** [URQR_Individual_Day12_Girish.pdf](URQR_Individual_Day12_Girish.pdf)  
**Recorded:** 2026-12-05  
**Repository target:** `Girish` / `origin/develop` / `v0.2.0` at `8fb067a`

The brief lists this Markdown file as the only file Girish may edit. No backend production or test source files were changed.

## Stage 1 — Live billing, menu, and outbox checks

**Status: partially complete; the API is live, with one receipt acceptance failure.**

- `/actuator/health` and `/actuator/health/readiness` returned `UP`; the supplied manager login succeeded. The shell still has no Docker CLI/engine access.
- CASH, UPI, and CARD payment requests each returned a `PAID` order state, and each paid order's receipt lookup returned HTTP 200 with `COMPLETED` status. These three QA payment orders remain in the local database; no external payment gateway was invoked.
- An unpaid order was created and cancelled. The order and bill view both show `CANCELLED`, but `GET /api/v1/orders/{orderId}/receipt` returned 404. The requested CANCELLED receipt acceptance check therefore failed.
- Menu category and item create/read/update checks passed. Posting the duplicate active item returned 409. The test item and category were deleted with HTTP 204, and a follow-up list check found no `D12-LIVE` test menu records.
- Live outbox delivery remains unverified. The realtime-token endpoint issued a token, but `/actuator/metrics` is unavailable, and this session has no read-only database connection or Centrifugo/log access to confirm `DELIVERED` state.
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
- The three live payment QA orders and the cancelled unpaid QA order remain in the local database; the temporary menu category/item were removed. The receipt endpoint 404 is an unresolved backend acceptance issue. The Day 12 brief lists only this completion record as Girish's safe-to-edit file, so no controller or service source was changed.
- To close the remaining evidence gaps, provide the sanitized database snapshot and its hotel ID (if the optional seed is required), plus the clean-DB QA/k6 logs and read-only outbox/Centrifugo evidence.
- GitHub Actions status is recorded from the supplied brief and local history; independent confirmation requires GitHub connectivity.

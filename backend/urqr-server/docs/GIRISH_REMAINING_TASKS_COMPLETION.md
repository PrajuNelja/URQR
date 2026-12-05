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

**Status: partial; log review completed, k6 completion reported by user but not independently verified.**

- The IDE Docker check showed the API, Postgres, Redis, and Centrifugo containers running; Postgres, Redis, and Centrifugo reported healthy.
- A follow-up API log scan at about 1:05 PM IST covered the prior 120 minutes and contained 771 lines. It found the same five HTTP 500 entries, all from my Actuator `/logfile`, `/metrics`, and `/loggers` probes at 12:44–12:45 PM; no additional 500s appeared after those probes. These probes mean the strict zero-500 total was not met, although no QA-route 500 was observed.
- A precise scan found 18 exception-bearing lines, but no Java stack-frame or `Caused by` lines. The earlier broad exception-pattern count was overinclusive. No matches appeared for password/token/secret/key leak patterns. Centrifugo had no log lines in the scanned period, so its quiet output cannot establish that no secrets were emitted there.
- The follow-up scan added 78 API lines since the 1:00 PM snapshot, with no new 500s. Successful requests are not access-logged in the captured output, so this does not prove Nayana's QA traffic occurred or completed.
- The user confirmed that Bharath's k6 run is done. However, at the latest log snapshot (about 1:05 PM IST), the scheduled 1:45–2:15 PM window was still in the future, no k6 container was listed, and the API log output did not identify k6 traffic. The run's timing and results therefore remain unverified from available evidence; no k6 summary was provided.

## Stage 3 — Migrations, regression suite, and evidence record

**Status: current backend regression passed; the Prajval snapshot check remains open.**

- On 2026-12-05, the full suite was rerun on current `Girish` HEAD `27c8c0d` with the cached Maven 3.9.11 and JDK 21.0.6: **157 tests across 29 suites, 0 failures, 0 errors, 0 skipped; BUILD SUCCESS**. Current Surefire reports are in `target/surefire-reports/`. `RlsAndAtomicityIntegrationTest` passed 4/4 and `ModularityTests` passed 1/1.
- The earlier dedicated migration run on `3d3939c` validated and applied Flyway V1–V21 to a fresh PostgreSQL Testcontainers database. A V15 upgrade fixture applied V16–V21, including V17's duplicate-name guard, with no validation or checksum errors. The Java source and test trees are unchanged from that run to current HEAD; the only file change under `src/main` is the CORS default in `application.properties`.
- The previously recorded billing JaCoCo result was **90.74% lines** (745/821) and **65.46% branches** (235/359). The report at [target/site/jacoco/index.html](../target/site/jacoco/index.html) was last generated before this rerun; `mvn test` did not regenerate coverage.
- The prior billing source scan found no `System.out` or `log.debug` matches.

**Sanitized snapshot check remains open.** The task-required sanitized database dump and hotel ID were not supplied. The provided login details do not replace that input. `src/main/resources/db/dev-seed.sql` is an opt-in seed that requires an existing hotel ID; it is not a complete database snapshot. Therefore V1–V21 were not run against Prajwal's specific snapshot, and its seeded menu/login contents were not independently verified.

## Stage 4 — CI, release tag, and branch sync

- The earlier [Stage 3/4 execution report](STAGE3_STAGE4_EXECUTION_REPORT.md) lists successful CI, Newman, Performance, and Stack Compliance runs for its `3d3939c` release checks. The local workflow files remain tracked with branch and `v*` tag triggers. Direct GitHub Actions pages were inaccessible during this pass, so status for current HEAD `27c8c0d` could not be independently verified.
- The current local `Girish` HEAD and `origin/develop` remote-tracking ref both resolve to `27c8c0d`. The annotated `v0.2.0` release tag still resolves to `8fb067a`; later development commits advanced `Girish` and `origin/develop` beyond that release. The release tag was left at its existing target.
- The local `origin/Girish` tracking ref resolves to `0e29de9`; local `Girish` is 17 commits ahead. No push was performed. Hosted branch refs could not be rechecked over the network.
- Sprint 2 retrospective attendance and sign-off were not confirmed in this session. No team message was sent; no connected messaging destination was available.

## Files and remaining inputs

- This completion record is the only repository file updated for this Day 12 pass. The task PDF and all source, frontend, QA, workflow, and sign-off files remain untouched.
- To close the remaining evidence gaps, provide the sanitized database snapshot and its hotel ID, plus the k6 run time/summary. Current GitHub Actions status and the hosted `Girish` branch could not be independently checked from this environment.

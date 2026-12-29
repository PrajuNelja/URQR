# URQR Day 12 — Stage 3 Execution Report

**Prepared:** 2026-12-05 (Asia/Kolkata)  
**Stage:** 3 — Clean Verification, Evidence Archive & Sign-Off  
**Verified revision:** `develop` / `467b72d445d4a5ade11c8e6d840b35ae9392c1af`  
**Verification checkout:** isolated `stage3-signed-off` checkout  
**Overall status:** automated checks passed; final shared QA sign-off remains pending

## 1. Workflow precheck

Checked the workflow definitions at the verified revision:

- `.github/workflows/ci.yml` runs on pushes to branches and `v*` tags, and pull requests to `main` or `develop`. Its Java 21 backend job runs `./mvnw clean test -B -Dspring.profiles.active=test` (with Maven fallback), using PostgreSQL and Redis services. This full suite includes `ModularityTests` and the RLS integration tests.
- `.github/workflows/qa-newman.yml` runs on backend, Postman collection, test-data, or runner changes, and supports pull requests and manual dispatch.
- `.github/workflows/qa-performance.yml` runs on backend, k6 test, or workflow changes, and supports pull requests and manual dispatch.
- `.github/workflows/stack-compliance.yml` checks dependency/import and infrastructure constraints on branch pushes and pull requests.

The Newman and performance workflows use path filters for push events. A backend change triggers them; a frontend-only push does not. The general CI workflow still runs for every branch push.

At the time of the remote Actions check, the four workflows on `develop` at this revision were green:

| Workflow | GitHub Actions run |
|---|---:|
| CI | 47502086091 |
| Stack Compliance | 47502086051 |
| Performance | 47502086014 |
| Newman | 47502086008 |

The corresponding `v0.2.0` tag workflow runs were also reported green in the same remote Actions check.

## 2. Backend verification

Ran the complete Maven test suite from `backend/urqr-server` on the isolated checkout at the revision above:

```text
mvn -B test
BUILD SUCCESS
Tests run: 157, Failures: 0, Errors: 0, Skipped: 0
Total time: 03:35 min
Finished: 2026-12-05 14:41:03 Asia/Kolkata
```

Testcontainers started PostgreSQL 18.7 successfully for integration coverage.

### Required security and architecture metrics

| Area | Result | Evidence |
|---|---:|---|
| Spring Modulith | **PASS — 1/1** | `ModularityTests.verifiesApplicationModuleStructure` |
| RLS and transaction atomicity | **PASS — 4/4** | Tenant row isolation/runtime-role RLS bypass; V16/V17 migration upgrade; concurrent business ID allocation; atomic rollback across order items, payments, and outbox |
| Auth/security unit tests | **PASS — 29/29** | Auth controller (8), token service (2), idempotency filter (6), realtime token controller (3), RSA key properties (2), tenant filter (4), tenant security service (4) |
| Full backend suite | **PASS — 157/157** | 29 Surefire suites; 0 failures, errors, or skips |

## 3. Log observation and remaining sign-off

During test shutdown, the test console emitted Lettuce/Netty `ERROR` messages with `RejectedExecutionException: event executor terminated` while Redis handshake listeners were being notified after an event loop had closed. The Maven suite still completed successfully. Because this is an error-level stack trace, the log-cleanliness part of the exit gate should be reviewed; this report does not claim the test console was free of error logs. No backend source was changed as part of this verification.

The final common Technical & QA sign-off has not been obtained. Per the requested handoff preference, the following is a **draft only** and has not been sent.

### Draft for Swaroopa

> Stage 3 verification on `develop` `467b72d` is complete: the full backend suite passed (157/157, zero failures/errors/skips), Spring Modulith passed (1/1), RLS/atomicity passed (4/4), and auth/security unit tests passed (29/29). The workflow definitions were checked, and CI, Stack Compliance, Performance, and Newman were green on the verified revision; the corresponding `v0.2.0` tag runs were also green in the remote Actions check. One test-shutdown caveat remains: Lettuce/Netty logged `RejectedExecutionException: event executor terminated` at error level after a Redis event loop closed. Please review that log item and add the shared Technical/QA sign-off before treating the Stage 3 exit gate as fully closed.

## 4. Change and release status

- No backend source files were edited.
- No push, merge, or release tag was created.
- This report is the only Stage 3 artifact created in the main checkout.
- The report records automated verification; it does not substitute for Swaroopa's review or the common Technical & QA sign-off.


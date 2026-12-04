# Stage 3 and Stage 4 Execution Report

**Date:** 2026-12-04
**Release:** `v0.2.0`
**Release commit:** `3d3939c9df6a9d96319dc4095d215d767d2260c2` (`ci: run release checks for v0.2.0`)

## Stage 3 — Verification and handoff

### Workflow precheck

Reviewed all four GitHub Actions workflows against the repository’s declared toolchains and checks:

- **CI:** Node 22 with pnpm 9, Java 21, Maven backend tests, and Go bridge verification/vet.
- **Newman:** Node 22 and `node scripts/run-newman-smoke.js`.
- **Performance:** k6 via `node scripts/run-k6-benchmark.js`.
- **Stack Compliance:** scans the repository for banned dependencies and deployment patterns.

Two release-check gaps were corrected in the workflow files: Go was pinned to the bridge module’s declared `1.27.4` instead of the moving `stable` alias, and all four workflows now trigger on `v*` tags. Branch triggers remain enabled. This is needed because GitHub does not evaluate path filters for tag pushes. See [GitHub Actions trigger documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).

### Backend, security, RLS, and Modulith checks

Ran `mvn -B test` on the signed-off `develop` commit before the workflow-only release change. Result: **157 tests across 29 suites; 0 failures, 0 errors, 0 skipped**.

Focused verification included:

- `RlsAndAtomicityIntegrationTest`: **4/4 passed**.
- `ModularityTests`: **1/1 passed**.
- Auth/security tests: **29 passed**, including authentication, tenant filtering, realtime-token behavior, and idempotency.
- `UrqrServerApplicationTests`: **14/14 passed**; the error-response assertion confirms `stackTrace`, `trace`, and `exception` are absent from client responses.
- Source scans found no `printStackTrace`/`getStackTrace` calls in auth/common and no temporary `System.out`, `System.err`, `printStackTrace`, `log.debug`, or `log.trace` calls in billing production/test code.

### Swaroopa handoff draft

Prepared, not sent (the selected handoff was a draft):

> Stage 3 verification is complete on release commit `3d3939c`. The backend suite passed 157/157 tests. RLS and atomicity passed 4/4; Modulith passed 1/1; auth/security passed 29 tests. Error-response checks confirmed stack traces and exception details are not returned to clients. The Stack Compliance, Newman, Performance, and CI workflows are green on both `develop` and `v0.2.0`.

The Newman workflow’s smoke runner and the performance runner use their configured mock fallback in CI; their green status verifies those workflow jobs, not a live hotel environment or browser-level two-tab rendering.

## Stage 4 — Release and branch synchronization

### `develop` checks

Pushed commit `3d3939c` to `origin/develop`. All four workflow runs completed successfully:

- [CI Pipeline #796](https://github.com/PrajuNelja/URQR/actions/runs/47325496301) — success.
- [Newman Pipeline #394](https://github.com/PrajuNelja/URQR/actions/runs/47325496322) — success.
- [Performance Pipeline #378](https://github.com/PrajuNelja/URQR/actions/runs/47325496292) — success.
- [Stack Compliance #809](https://github.com/PrajuNelja/URQR/actions/runs/47325496462) — success.

### Release tag checks

Created and pushed the annotated tag `v0.2.0` with message `Sprint 2 Release`. The tag resolves to the same release commit. All four tag-triggered runs completed successfully:

- [CI Pipeline #798](https://github.com/PrajuNelja/URQR/actions/runs/47326346781) — success.
- [Newman Pipeline #396](https://github.com/PrajuNelja/URQR/actions/runs/47326346839) — success.
- [Performance Pipeline #380](https://github.com/PrajuNelja/URQR/actions/runs/47326346817) — success.
- [Stack Compliance #811](https://github.com/PrajuNelja/URQR/actions/runs/47326346785) — success.

Fast-forwarded `origin/Prajval` from `d32a7e4` to the `v0.2.0` commit. `origin/develop`, `origin/Prajval`, and the tag’s target all resolve to `3d3939c`.

The fast-forward triggered another four checks on `Prajval`; all completed successfully:

- [CI Pipeline #799](https://github.com/PrajuNelja/URQR/actions/runs/47327102088) — success.
- [Newman Pipeline #397](https://github.com/PrajuNelja/URQR/actions/runs/47327102810) — success.
- [Performance Pipeline #381](https://github.com/PrajuNelja/URQR/actions/runs/47327102084) — success.
- [Stack Compliance #812](https://github.com/PrajuNelja/URQR/actions/runs/47327102018) — success.

### Team release announcement draft

Prepared, not sent: no connected team messaging destination was available.

> Sprint 2 release `v0.2.0` is tagged at `3d3939c`. All four GitHub Actions checks passed on both `develop` and the release tag. `Prajval` has been fast-forwarded to the release commit. The local backend suite passed 157/157 tests, including RLS/atomicity and Modulith checks.

### Sprint 2 retrospective

The planned 4:05–4:45 PM local retrospective window had ended by the time the verification finished. No meeting link or later invitation was provided in this conversation, so attendance is not claimed. Suggested async notes:

- Keep release workflows pinned to declared toolchains and ensure release tags run the same four gates as `develop`.
- Record the local backend suite separately from CI smoke/performance jobs that use mocks.
- Carry live two-tab/browser rendering and any live-environment load checks into the QA handoff.

## Files changed for this execution

- `.github/workflows/ci.yml`
- `.github/workflows/qa-newman.yml`
- `.github/workflows/qa-performance.yml`
- `.github/workflows/stack-compliance.yml`
- This report.

No frontend files or backend application source files were changed. The pre-existing deletions under the repository-root `docs/` directory were left untouched. The protected `URQR_Week2_Technical_SignOff.md` was not edited.

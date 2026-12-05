# Day 12 Execution Report - Stages 1, 3 and 4

**Date:** 2026-12-04
**Release:** `v0.2.0`
**Final Stage 3 content SHA:** `348269453fa363ebe88040834c8652f8e60ce96b` (Girish and Swaroopa deliverables merged after the earlier `3d3939c` release-check snapshot)

## Stage 1 - Live verification and merge-gate precheck

**Run date:** 2026-12-05
**Target:** local API at http://localhost:8080

### Live RLS and authorization checks

- The API health endpoint returned HTTP 200 with status UP.
- Hotel A and Hotel B category and order lists returned HTTP 200. A Hotel A category and order were absent from Hotel B's lists; direct reads by Hotel B returned HTTP 404.
- Daily sales for 2026-12-04 were tenant-scoped: Hotel A returned 1424.98; Hotel B returned 0.
- An anonymous request and a signed, expired Hotel A access token returned HTTP 401. A PLATFORM_ADMIN token calling the manager-only menu endpoint returned HTTP 403.
- The checked 401, 403, and 404 payloads contained no stackTrace, trace, or exception fields.
- A temporary Hotel B manager was provisioned for the checks and then deactivated successfully (HTTP 200). The normal audit entries for provisioning and deactivation remain.

### Workflow and file-lock precheck

- All four tracked workflows (ci.yml, qa-newman.yml, qa-performance.yml, and stack-compliance.yml) are present, have no local diff, and include branch-push and v* tag triggers.
- .git/index.lock was absent.
- The working tree has pre-existing deletions under the repository-root docs/ directory and an untracked frontend/manager-pos/dev-dist/ directory. The current Prajval branch is 20 commits ahead of origin/Prajval. These files and refs were left untouched, and no push was performed.
- Gate: live RLS/authentication checks passed. Window A merge readiness still needs owner review of the existing worktree changes and branch divergence.

### Stage 1 handoff draft

Prepared, not sent, per the draft-only handoff preference:

> Live Stage 1 checks passed on localhost:8080: Hotel B could not read Hotel A menu or order records; anonymous and expired-token requests returned 401; the wrong role returned 403; and error payloads exposed no stack details. All four workflows are tracked and have no local diff. The merge gate still needs review of the existing dirty worktree and Prajval branch divergence.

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

## Final Stage 3/4 closeout — 2026-12-05

This section supersedes the earlier Stage 3/4 status above where the upstream branches and release tag had since advanced.

### Stage 3 — sequential deliverable merge and verification

- Refreshed from GitHub `develop` at `fd83307965dff95350dbdef4ad68aac88bd496ed`. The Manasa architecture/design docs, Bharath Playwright summary (`qa/evidence/playwright-summary.json`, 22/22 passed), Nayana QA sign-off, Vennela readmes, and sanitized snapshot evidence were already present on that revision.
- Merged Girish's latest documentation commit (`b2ee7d7`, `GIRISH_REMAINING_TASKS_COMPLETION.md`) and Swaroopa's owner-authored technical sign-off (`81224d5`) sequentially. The final Stage 3 content merge is `348269453fa363ebe88040834c8652f8e60ce96b`.
- `ModularityTests` passed on that merged revision: **1 test, 0 failures, 0 errors, 0 skipped**. The full backend suite passed on its immediately preceding `develop` parent: **157 tests across 29 suites, 0 failures, 0 errors, 0 skipped**, including RLS/atomicity 4/4. The merge commits changed documentation only; backend application and workflow files match `fd83307`.
- GitHub Actions had 4/4 successful runs on `develop` at `fd83307` before these documentation-only merges: [CI #902](https://github.com/PrajuNelja/URQR/actions/runs/47508778916), [Newman #465](https://github.com/PrajuNelja/URQR/actions/runs/47508778959), [Performance #452](https://github.com/PrajuNelja/URQR/actions/runs/47508778894), and [Stack Compliance #915](https://github.com/PrajuNelja/URQR/actions/runs/47508778933). Final-SHA Actions verification is recorded after release promotion below.
- The full-suite console emitted Lettuce/Netty executor-shutdown `RejectedExecutionException` traces during test cleanup despite Maven finishing `BUILD SUCCESS`; all reported tests passed. Treat this as test-process cleanup noise, not an HTTP error-response failure.

### Stage 4 — final release promotion and branch sync

- Before promotion, the remote annotated `v0.2.0` tag still pointed to `467b72d445d4a5ade11c8e6d840b35ae9392c1af`; `develop` was `fd83307`. The latest Girish and Swaroopa owner branches were merged before release. All ten team branches were verified as ancestors of the merged Stage 3 revision and are eligible for fast-forward to the final report-bearing release head.
- The final report-bearing commit is a documentation-only closeout on top of the content SHA above. Stage 4 promotes that commit to `develop` and the annotated `v0.2.0` tag, then fast-forwards all ten team branches to it. Since a report cannot contain its own commit hash, the exact final SHA is resolved from `git rev-parse develop` and must equal `git rev-parse 'v0.2.0^{}'`; final-SHA Actions results are reported in the completion handoff.
- Sprint 2 retrospective attendance was not claimed; async notes above remain the documented handoff.

### Known follow-ups retained

- `/pos/billing` Lighthouse performance scored 62 against the 90 target.
- The two-tab Centrifugo UI toast was measured at 896 ms against the 500 ms target.
- Existing-data replay and V17 duplicate-name preflight against Prajval's populated snapshot remain unverified; the schema-only restore does not prove this check.
- Formal Sprint 2 retrospective closure remains unconfirmed.

These gaps remain visible and are not represented as passed gates. No frontend files or backend production source were changed in this closeout.

## Stage 4 completion addendum — 2026-12-05

This addendum records the final refresh after the preceding closeout. It supersedes the earlier release-ref status above.

### Frozen develop and release sync

- The refreshed GitHub `develop` was `fc86e0c227929ea55485eb9cac07a94e9bd7cbb2` (`Merge branch 'Prajval' into develop`). It includes the prior Stage 3 release commit `c476e8914f2b7ad5a1cd0bff46c1b80482ef8f8b`; the changes since that release are documentation-only. Application source and `.github/workflows/` are unchanged.
- Before this final sync, GitHub `Prajval` was `8f823c2009cd4a09ea9722a5946223dc8e7b1d8d`, the annotated `v0.2.0` tag targeted `c476e89`, and the other nine team branches targeted `c476e89`. All were ancestors of frozen `develop` and eligible for fast-forward.
- GitHub Actions were **4/4 successful on frozen `develop` at `fc86e0c`**: [CI #923](https://github.com/PrajuNelja/URQR/actions/runs/47513058841), [Newman #485](https://github.com/PrajuNelja/URQR/actions/runs/47513058675), [Performance #472](https://github.com/PrajuNelja/URQR/actions/runs/47513058687), and [Stack Compliance #936](https://github.com/PrajuNelja/URQR/actions/runs/47513058680).
- This report-only closeout is included in the final release head. The annotated `v0.2.0` tag and all ten team branches are promoted to that head; its exact commit is resolved from `develop` and `v0.2.0^{}` because a report cannot embed its own commit hash. The final `develop` and tag workflow runs are checked after promotion.

### Sprint 2 retrospective — asynchronous closeout

The retrospective is closed as a written asynchronous review. No live meeting or attendee list is claimed, and no message was sent. Recorded follow-ups:

1. Keep CI toolchain versions pinned and verify the same four workflows on the release tag and development branch.
2. Label mock-backed CI smoke/performance results separately from live browser and hotel-environment evidence.
3. Add populated-database replay coverage for the V17 duplicate-name preflight before treating the sanitized schema restore as existing-data verification.
4. Track the `/pos/billing` Lighthouse score (62 against 90) and two-tab Centrifugo toast latency (896 ms against 500 ms) as open performance work.

This closes the retrospective record without claiming that the performance or existing-data follow-ups have passed.

### Final release CI results — `11d2902`

GitHub Actions API confirmed all four pipelines green on the same final release SHA on both `develop` and annotated `v0.2.0`:

| Pipeline | `develop` | `v0.2.0` |
|---|---|---|
| CI | [#936 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514121695) | [#928 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514117119) |
| Newman | [#498 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514121801) | [#490 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514117133) |
| Performance | [#485 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514121670) | [#476 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514117083) |
| Stack Compliance | [#949 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514121690) | [#940 — success](https://github.com/PrajuNelja/URQR/actions/runs/47514117165) |

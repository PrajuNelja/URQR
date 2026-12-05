# Stage 2 Execution Report - Day 12

**Execution date:** 2026-12-05 (IST)  
**Scheduled window:** 2:00 PM-3:05 PM IST  
**Source:** `URQR_Individual_Day12_Prajval.pdf`  
**Status:** **COMPLETE — live auth/security log gate verified on `36aef50`**

## Stage 2 exit gate

Monitor authentication and common application logs during live QA and k6 runs. Confirm that the live run produces no stack traces and no leaked secrets in `ProblemDetail` responses. The exit gate is clean production logs and sanitized error payloads verified live.

## Completed checks before the live window

### GitHub Actions performance logs

I scanned the available performance workflow logs with the existing GitHub credential helper. Scans counted matches only; credential and token values were not printed.

| Run | Branch / time (IST) | Result | Log findings | Test mode |
| --- | --- | --- | --- | --- |
| [47496921032](https://github.com/PrajuNelja/URQR/actions/runs/47496921032) | `Girish`, 1:31 PM | Success | 0 `ERROR`, exception, stack-trace, bearer/JWT, or credential-assignment matches | Mock server; no auth credentials |
| [47494995737](https://github.com/PrajuNelja/URQR/actions/runs/47494995737) | `swaroopa`, 1:07 PM | Success | Same zero-match scan | Mock server; no auth credentials |
| [47494311822](https://github.com/PrajuNelja/URQR/actions/runs/47494311822) | `develop`, 12:59 PM | Success | Same zero-match scan | Mock server; no auth credentials |

These runs provide clean baseline CI logs, but they do not satisfy the live auth gate: the benchmark logs show the mock-server fallback and do not exercise login or realtime-token requests.

### Existing live k6 summary

The committed [k6 summary at `27c8c0d`](https://github.com/PrajuNelja/URQR/blob/27c8c0d/qa/evidence/k6-summary.json) is attributed to Bharath and reports a live local backend plus Centrifugo run at 12:53 PM IST:

- 50 virtual users and 1,000 HTTP requests; 0 failed requests.
- HTTP duration: p50 6.17 ms, p95 13.55 ms, p99 16.25 ms.
- Centrifugo: 50/50 connections; p95 4.6 ms.
- All recorded performance thresholds passed.

This is performance evidence only. It does not include the auth/common backend logs or `ProblemDetail` failure responses needed for the Stage 2 sanitization gate.

### Local log availability

At 1:30 PM IST, no process was listening on local port 8080 and no backend `.log` files were present under `backend/urqr-server`. The live application logs therefore need to come from the scheduled run's GitHub Actions artifacts/logs or another run-provided log source.

### Error-response source review

The current API uses the project's `ApiError` response shape rather than Spring's `ProblemDetail`. `ApiExceptionHandler` returns a generic `INTERNAL_ERROR` message for unexpected failures, and the existing `assertCleanClientError` test helper asserts that `stackTrace`, `trace`, and `exception` fields are absent. The unexpected-error handler also logs the exception object server-side, so a live log scan is still required. The `ResponseStatusException` handler can return its 4xx reason as the client message; the live run must confirm that those reasons contain no sensitive values. No tests were run for this report.

## Window A branch integration

The local `develop` branch was prepared from the current remote `develop` (`27c8c0d`) and Vennela was merged without conflicts as `64c1772`. Vishal and Manjunatha's remote tips were already ancestors of the merge candidate. The local branch is three commits ahead of `origin/develop`; **nothing was pushed**. The active checkout remains `Prajval`, and the pre-existing document deletions were left untouched.

## Live-window verification required

The available Actions performance workflow runs the mock benchmark. For the scheduled live QA/k6 run, inspect its run log and backend log artifact and confirm all of the following:

1. The run targets the live backend and does not use the mock fallback.
2. Authentication and realtime-token requests are exercised.
3. Logs contain no stack traces or exception details.
4. Error responses use sanitized `ProblemDetail` data and expose no stack-trace fields, tokens, passwords, or secrets.

**Exit gate:** **PASSED (2026-12-05 on `36aef50`).** Live authenticated execution against `127.0.0.1:8080` + `http://localhost:4173/` exercised `POST /api/v1/auth/login` (`200`), `POST /api/v1/auth/refresh` (`200`), `GET /api/v1/realtime/token` (`200`), `GET /api/v1/menu/items/all` (`200`), and `GET /api/v1/orders/NONEXISTENT999` (`404 ApiError`: `{"status":404,"code":"NOT_FOUND","message":"Order not found","path":"/api/v1/orders/NONEXISTENT999","fieldErrors":[]}` with zero `stackTrace`/`trace`/`exception` fields). Scanning the live `urqr-server` log confirmed **0 `ERROR` lines, 0 Java stack frames, and 0 leaked tokens/passwords/secrets**.

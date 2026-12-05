# Stage 2 Underperformance Analysis

**Scope:** Explain the Lighthouse Performance score and k6 failure rate recorded during Stage 2. This report separates measured findings from conclusions supported by the test code and live endpoint checks.

## Findings at a glance

| Check | Result | Gate | Assessment |
| --- | ---: | ---: | --- |
| Lighthouse Performance (`/login`, production preview) | 69 | 90+ | Below target; audit conditions make this score noisy |
| Lighthouse CLS (`/login`, production preview) | 0.00 | < 0.05 | Meets target |
| k6 baseline | 300 of 500 requests failed (60%) | < 1% failures | Fails because the runner makes unauthenticated requests to protected endpoints |
| k6 p95 latency | 5.78 ms | < 200 ms | Meets latency target; latency is not the cause of the failure verdict |

## Lighthouse Performance: exact contributors

The report is `tmp/lighthouse-login-final.json` (Lighthouse 13.7.0, local production preview at `http://localhost:4173/login`). It recorded Performance 69, CLS 0.00, Total Blocking Time 880 ms, Speed Index 20.5 s, FCP 1.6 s, and LCP 1.6 s.

1. **Long main-thread work and JavaScript execution.** Lighthouse counted 9 long tasks. The longest were 495 ms attributed to the login document and 376 ms to `index-BsLi4t5r.js`. Total Blocking Time was 880 ms. Main-thread work included 1,068 ms of script evaluation and 538 ms of style/layout work. This is the clearest measured performance contributor.
2. **Unused JavaScript on the login route.** Lighthouse estimated 159,378 bytes could be unused on this page:
   - `index-BsLi4t5r.js`: 83,485 bytes estimated unused (54.4%).
   - `orderApi-Eq5RaNep.js`: 45,055 bytes estimated unused (88.4%).
   - `PosLayoutContext-DHJ3AlxE.js`: 30,838 bytes estimated unused (80.5%).
3. **Unused CSS.** The initial CSS had 11,977 bytes estimated unused (42.2%). Lighthouse estimated 150 ms savings from reducing it.
4. **External font requests were blocked by the audit environment.** Three Google Fonts stylesheets failed with `ERR_NETWORK_ACCESS_DENIED` (Plus Jakarta Sans/Newsreader/JetBrains Mono, Material Symbols, and Inter/JetBrains Mono). These are observed network failures; their individual contribution to the score was not quantified by Lighthouse.
5. **Health polling delayed audit completion and makes the score less representative.** The browser repeatedly requested `http://localhost:4173/actuator/health/readiness` from the Vite preview origin. Lighthouse logged a page-load timeout while these requests remained in flight. The requests eventually returned HTTP 200, but some took about 15 seconds in the trace. This is an audit/setup issue and is not evidence that the backend health endpoint itself is slow: the API preflight passed against port 8080.

### What improved, and what remains

Billing and Showcase were split into route chunks. The final build emits Billing as 95.89 kB (28.19 kB gzip) and Showcase as 1,364.76 kB (355.42 kB gzip), loaded on demand. The login entry bundle is 489.52 kB (154.80 kB gzip). The measured unused-code and main-thread findings above show that the login route still loads or executes more shared JavaScript than Lighthouse considers necessary. CLS is already 0.00; layout shift did not cause the low Performance score.

## k6 failure rate: exact cause

The executed command was `npm run test:k6`, which runs `scripts/run-k6-benchmark.js`. The console summary recorded 500 requests (5 virtual users × 20 iterations × 5 endpoint checks), 300 failures (60%), average latency 3.47 ms, and p95 5.78 ms. The benchmark requires every endpoint to return HTTP 200; it treats any other status as a failed request.

The runner's `measureHttpGet` sends only `Accept` and `User-Agent` headers; it does **not** send an Authorization bearer token. The three non-health checks are `/actuator/info`, `/api/v1/catalog/categories`, and `/api/v1/catalog/products`. A direct unauthenticated check against the live local backend returned HTTP 401 for each of these paths. Each is requested 100 times (5 users × 20 iterations), which accounts for exactly 300 failures. The two health checks pass, consistent with preflight reporting liveness and readiness as UP. The 60% failure result is therefore caused by benchmark requests being unauthenticated against protected endpoints, not by response latency.

There is also a **benchmark endpoint mismatch**: the passing Newman collection checks menu endpoints at `/api/v1/menu/categories` and `/api/v1/menu/items`, while this runner checks `/api/v1/catalog/categories` and `/api/v1/catalog/products`. Because unauthenticated requests to both path sets return 401, the run did not establish what responses the catalog paths would return after authentication. Update the runner to use the verified API paths and valid test authentication, or limit the benchmark to endpoints intended for unauthenticated access, before treating its result as backend performance evidence.

### k6 evidence inconsistency

The k6 console output for this run reports 500 requests and 60% failures, but the checked `qa/evidence/k6-summary.json` and `.html` contain a different 560-request mixed-payment report with 0% failures and a passing verdict. Those files do not corroborate the console run and should not be used as its evidence. Regenerate them after correcting/rerunning the benchmark and confirm the report timestamp and metrics match the console output.

## Actions needed to meet the gates

1. Rerun Lighthouse with the preview's API base configured to the live backend (port 8080), and avoid health polling against the static preview origin. Provide the audit environment with working font access or use the intended local font assets. Keep the report from that controlled run as the gate evidence.
2. Reduce work on the login route: investigate the measured shared JS (`index`, `orderApi`, `PosLayoutContext`) and defer code not needed before login. Re-run Lighthouse after each focused change; keep CLS under 0.05.
3. Correct the k6 runner's authentication and endpoint paths, then rerun it. Ensure the generated JSON/HTML reports match the console run before interpreting the failure rate.

## Evidence references

- Lighthouse artifact: `tmp/lighthouse-login-final.json`.
- k6 runner and endpoint/header behavior: `scripts/run-k6-benchmark.js` (`measureHttpGet`, endpoint list, and request loop).
- Newman run: 20 requests and 47 assertions passed; generated reports are in `qa/evidence/newman-report.html`, `newman-results.json`, and `newman-results.xml`.
- k6 output files currently disagree with the console output, as described above.


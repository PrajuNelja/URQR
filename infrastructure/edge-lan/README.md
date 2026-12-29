# URQR Task 1 — localhost QA edge rehearsal

## Scope

This additive pilot uses the already-running **isolated Task 3 QA** Spring Boot,
PostgreSQL, Redis and Centrifugo project as a local processing stack. The gateway
is deliberately **localhost-only**. It is not a production LAN edge rollout,
a second business engine, an offline cloud reconciliation implementation, or
proof that every URQR workflow works during a true WAN outage.

No existing Java, frontend, billing, payment, Docker Compose or CI files are
modified. No new backend containers are launched; the existing original
application at port 8080 is not routed or reconfigured. The three uncommitted
Task 5 files remain untouched.

## Approved additions

- `edge-gateway.js`: native Node HTTP/static/WebSocket gateway and optional
  isolated UI build preparation; no additional runtime dependencies.
- `edge-gateway.test.js`: loopback fixture tests for gateway behaviour.
- `README.md`: scope, usage and scenario acceptance.

## Gateway contract

| Item | Address |
| --- | --- |
| Existing QA API | 127.0.0.1:18080 |
| Existing QA Centrifugo | 127.0.0.1:18000 |
| POS / waiter / KDS gateway | http://127.0.0.1:18173 |
| Customer gateway | http://127.0.0.1:18174 |

At startup the runner checks local Docker context, the explicit Task 3 QA
project `urqr-task3-qa-00a00563`, Compose service and network ownership,
loopback published ports and internal backend DB/Redis/Centrifugo URLs. Runtime
rechecks reject requests when ownership becomes uncertain. The gateway only
forwards `/api/v1` and descendants, the readiness endpoint, and the realtime
WebSocket at `/connection/websocket`; it rejects other actuator/internal
routes, unexpected Host/Origin, ambiguous paths and external redirects.
Original backend authorization is preserved. No credentials or request payloads
are printed by the gateway. A failed upstream request returns 503 and does not
invent a successful order. The gateway intentionally limits request bodies to
4 MiB; this pilot is for order/KDS traffic, not large file uploads.

The gateway does not own business data, generate bill totals or implement
payments. Actual test orders are processed and persisted by the local QA
backend and its QA database. Durable replay to a real cloud endpoint,
single-writer policy, reconciliation and idempotency across edge/cloud must be
designed and validated with Task 2 before enabling real offline operations.
If a forwarded write times out the outcome may be uncertain; use the existing
operation idempotency contract, not an automatic blind retry.

## Phase 1: verify and start API-only pilot (no existing data writes)

From the URQR repository root:

```powershell
node --test infrastructure/edge-lan/edge-gateway.test.js
node infrastructure/edge-lan/edge-gateway.js preflight
node infrastructure/edge-lan/edge-gateway.js serve
```

The last command runs in the foreground. In another PowerShell window:

```powershell
curl.exe -sS http://127.0.0.1:18173/edge/health
curl.exe -sS http://127.0.0.1:18174/edge/health
curl.exe -sS http://127.0.0.1:18173/actuator/health/readiness
curl.exe -sS http://127.0.0.1:18174/actuator/health/readiness
curl.exe -sS -o NUL -w "%{http_code}" http://127.0.0.1:18173/api/v1/kitchen/orders
curl.exe -sS -o NUL -w "%{http_code}" http://127.0.0.1:18173/actuator/env
curl.exe -sS http://127.0.0.1:8080/actuator/health/readiness
```

Expect UP through both gateway ports, an auth rejection 401/403 on the
unauthenticated kitchen endpoint, 404 on the blocked actuator route, and UP
on the original backend. These are real local routing evidence, not a real
order-to-kitchen or WAN failure test. Stop only the foreground gateway with
Ctrl+C. No existing containers need to be restarted or stopped.

## Phase 2: dedicated UI builds (optional after resource and scope approval)

Existing dist assets may embed production or original backend addresses and
are intentionally not used. When memory permits, execute:

```powershell
node infrastructure/edge-lan/edge-gateway.js prepare-ui
```

This prepares two **sequential Vite builds in a fresh OS temporary directory**,
with explicit QA API/realtime endpoints, mock mode disabled, replay disabled
for this isolated pilot, and no physical bridge target. It does not overwrite
existing application dist folders. The command prints a temporary UI directory.
After stopping the API-only gateway, run:

```powershell
node infrastructure/edge-lan/edge-gateway.js serve "<printed-temp-directory>"
```

The gateway validates that directory's QA marker, then serves POS and customer
assets from separate local origins. CSP restricts network/resource destinations
for this local QA pilot; don't treat this as an Internet-wide sandbox or a
production security configuration. Review actual browser network requests and
test the application setup; build-time env support and realtime connections
must be confirmed on target repo. Use only synthetic accounts, menu and table
fixtures in the isolated Task 3 QA hotel. Do not submit real payments or use
real printer hardware. Approved synthetic writes can be performed only after
confirming tenant identity and test scope. Existing app source is not modified.

## Scenario map and limitations

| Proposed scenario | Evidence |
| --- | --- |
| T1-02 | Local gateway and upstream readiness; actual WAN outage still pending. |
| T1-05/T1-07 | Two loopback portals share one test upstream in fixture tests; actual authenticated order and KDS state pending. |
| T1-21 | Backend authorization preservation; real unauthorized API check proposed. |
| T1-24 | Host/origin rejection; production trusted TLS/DNS not implemented. |
| T1-26 | Failed upstream returns 503; no fictitious order success. |
| Realtime | WebSocket upgrade fixture test; actual Centrifugo subscription and KDS event expected in live test. |
| All other P0/P1 | Follow Task 1 QA plan; not automatically passed by these tests. |

Do not mark Task 1 production complete until an approved isolated LAN, at least
two separate devices, trusted local QR/DNS/HTTPS, actual WAN-disconnected order
to KDS flow, persistence/recovery, approved offline identities and Task 2
cloud sync are validated. Do not expose LAN interfaces or modify firewall,
router, DNS, payment policy or production databases for this pilot.

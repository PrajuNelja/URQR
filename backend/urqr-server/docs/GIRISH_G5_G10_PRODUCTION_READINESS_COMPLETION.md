# Girish G5–G10 Production Readiness Completion

Branch: `phase3/girish`

## G5 — Payment gateway and webhook

- Added the provider-neutral `PaymentGatewayClient` contract, a non-production stub, and the production Razorpay Payment Link adapter for UPI and card checkout.
- Intent responses carry the hosted payment URL and provider transaction ID. The signed webhook maps captured, failed, and refund events; duplicate capture/refund delivery remains idempotent.
- Production startup requires real Razorpay credentials and a unique webhook secret of at least 32 bytes. No provider secret is stored in Git.
- Mock HTTP contract tests cover UPI and card link creation. The Swagger-backed integration test covers capture, failure, refund, duplicate delivery, and persisted payment/order state.

## G6 — Daily Sales latency and cache invalidation

- Enabled Redis-backed Spring caching with a 3-second `dailySales` TTL and a 20-second public menu TTL.
- Daily Sales entries are evicted after payment, cancellation, and kitchen status/completion changes. Public menu entries are evicted after committed item and category changes.
- Set production `DB_POOL_MAX_SIZE` to 45; the Compose and sample environment use the same setting.
- The existing `qa/load/peak-order-burst.js` load script runs 100 QR users plus 20 POS/Kitchen users and has a `daily_sales_duration: p(95)<200` threshold. A live k6 run was not performed because k6 is not installed in this environment.

## G7 — Production observability

- Exposed health, info, and Prometheus metrics on management port 8081. Compose exposes that port only on its private network; Nginx does not proxy it.
- Production console logs use ECS JSON with correlation ID and authenticated hotel ID fields. Request logging records method, path, status, and duration only; it does not log authorization headers, cookies, request bodies, or webhook signatures.
- Added Sentry Spring Boot integration with default PII disabled. Production startup rejects a missing/example Sentry DSN. `.env.prod.example` contains placeholders only.

## G8 — Windows printer recovery

- The bridge has a durable local spool for offline receipts and table QR jobs, with bounded queue size, per-order pending deduplication, restart recovery, and retry after printer reconnection.
- `/health` remains a process liveness check; `/ready` reports `503` while the printer is offline; `/status` and WebSocket status events report connectivity and pending jobs. Queued WebSocket responses include `queued` and `queueId`.
- The Windows installer secures the ProgramData spool for SYSTEM/Administrators and registers a startup task with retry-on-failure. The bridge README documents the operator recovery steps and warns against manual reprints while jobs are pending.
- Added Go tests for spool persistence, deduplication, and reconnect delivery. They could not be run because Go is not installed in this environment.

## G9 — Production proxy and backup packaging

- Nginx now supports HTTPS on 443 using externally supplied Cloudflare Origin CA certificate/key files, redirects normal HTTP traffic to HTTPS, preserves `/healthz`, and keeps WebSocket `Upgrade`/`Connection` headers and long timeouts.
- Compose has per-service memory limits and 10 MB / five-file log rotation. The Prometheus management port remains private.
- PostgreSQL backups are compressed, encrypted with OpenSSL AES-256-CBC/PBKDF2, checksum-verified, and retention-pruned. Added a guarded restore script that requires `RESTORE_CONFIRM=I_UNDERSTAND` and uses a single transaction. The backup image installs the OpenSSL CLI explicitly.
- The production host still needs its Cloudflare Origin CA files and Full (strict) setting. No Cloudflare dashboard changes or live backup/restore drill were performed here.

## G10 — Verification and release gate

- `cd backend/urqr-server; .\mvnw.cmd -q verify` — **PASS**. Surefire reports show 234 tests, 0 failures, 0 errors, 0 skipped. Testcontainers connected to Docker Desktop, started Redis and PostgreSQL 18.7, and the integration tests applied Flyway migrations through V29.
- `git diff --check` is part of the final pre-push check.
- Go tests, the 120-VU k6 run, `docker compose ... config`, `nginx -t`, encrypted backup/restore, actual Razorpay UAT, and Windows printer reboot/reconnect remain live environment checks because their required CLI tools, credentials, certificate files, or hardware are not available here.

## Deployment checks

1. Set real values in the untracked production environment file, including `PAYMENT_WEBHOOK_SECRET`, Razorpay credentials, Sentry DSN, `BACKUP_ENCRYPTION_KEY`, and paths to the Cloudflare Origin CA certificate/key.
2. Configure Cloudflare SSL/TLS to **Full (strict)** for the three hostnames and install a matching, unexpired origin certificate before starting Nginx.
3. Build the Go bridge on the Windows POS host, run `scripts/install-windows-service.ps1` from elevated PowerShell, disconnect/reconnect the printer, then confirm `/status` reports `pendingJobs: 0` after recovery.
4. Run `docker compose --env-file <production-env-file> -f docker-compose.prod.yaml config`, `nginx -t`, the 120-VU k6 script, and an encrypted backup restore into an empty staging database before production sign-off.

# Girish G1/G2 Production Security and Infrastructure Completion

**Date:** 2026-12-10  
**Scope:** G1 production CORS, security configuration, and rate limiting; G2 production Compose, Nginx, bridge startup packaging, and database backups.

## G1 — Production security and rate limiting

- Added configurable `app.cors.allowed-origins` with localhost development origins and the `order`, `pos`, and `admin` NeljaTech origins. Production requires `CORS_ALLOWED_ORIGINS`.
- Kept Springdoc Swagger UI and API docs disabled in the production profile.
- Added an atomic Redis fixed-window limiter: 60 requests per minute per client IP on `/api/v1/public/**`, and 15 per minute per client IP on `POST /api/v1/auth/login`. Rejections return HTTP 429 with `Retry-After` and rate-limit headers.
- OPTIONS preflight requests bypass the limiter. Development fails open on Redis errors; production is configured to fail closed.
- Production trusts the forwarded client IP only after Nginx has accepted the Cloudflare visitor-IP header from a configured Cloudflare address range. The Nginx ranges should be refreshed against Cloudflare's [IPv4](https://www.cloudflare.com/ips-v4) and [IPv6](https://www.cloudflare.com/ips-v6) lists when they change.

## G2 — Production packaging

- Added `docker-compose.prod.yaml` with PostgreSQL, Redis, Centrifugo, backend, Nginx, and daily backup services. Required production credentials are injected from the environment; the example file contains placeholders only.
- Added `.env.prod.example` with the required database, Redis, Centrifugo, RS256, platform-admin, webhook, CORS, rate-limit, and backup settings. Centrifugo's allowed browser origins are supplied as a space-separated list, per its [configuration documentation](https://centrifugal.dev/docs/server/configuration).
- Added `infrastructure/nginx/neljatech.conf` to route the three site hosts to their static roots, `/api/v1` to backend port 8080, and `/connection/websocket` to Centrifugo port 8000 with upgrade headers and long timeouts.
- Added `backend/urqr-bridge/scripts/install-windows-service.ps1`. It builds `urqr-bridge.exe` for Windows amd64 and registers a SYSTEM startup scheduled task. The bridge is a console process, so the installer uses Task Scheduler rather than claiming it implements the Windows Service Control Manager protocol.
- Added `infrastructure/backup/pg_backup.sh` to write a checked, non-empty `.sql.gz` dump atomically and remove matching archives older than the configured retention period. Compose runs it daily.

## Verification and outstanding environment requirements

- Static checks passed: installer PowerShell syntax parsed, required Compose variables were present in the example file, no trailing whitespace was found in the scoped files, and `git diff --check` passed.
- Docker Compose config validation, container `nginx -t`, backup execution, Maven verification, and bridge build/listener checks were not run because Docker, Maven, Go, Java, and Nginx executables were unavailable in the environment. Runtime acceptance is therefore pending those tools.
- `frontend/apps/customer-web/dist` and `frontend/apps/admin-web/dist` are absent in this checkout. Compose uses bind mounts with host-path creation disabled, so those builds must exist before starting the production stack. The existing `frontend/manager-pos/dist` was left untouched.
- The repository's existing `.gitignore` pattern `.env.*` ignores `.env.prod.example`. The file exists in the workspace; `.gitignore` was left unchanged to stay within the requested file scope.
- No commit or push was made.

## Files changed

- `backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java`
- `backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/PublicRateLimitFilter.java`
- `backend/urqr-server/src/main/resources/application.properties`
- `backend/urqr-server/src/main/resources/application-prod.properties`
- `docker-compose.prod.yaml`
- `.env.prod.example`
- `infrastructure/nginx/neljatech.conf`
- `infrastructure/backup/pg_backup.sh`
- `backend/urqr-bridge/scripts/install-windows-service.ps1`
- `backend/urqr-server/docs/GIRISH_G1_G2_PRODUCTION_SECURITY_INFRA_COMPLETION.md`

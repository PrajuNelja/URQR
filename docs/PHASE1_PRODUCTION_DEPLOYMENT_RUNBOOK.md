# URQR Phase 1 — Production Deployment Runbook

> **Owner:** Manjunatha S (`@Manjunatha-S`) • **QA / Bridge Partner:** Bharath (`@Bharath`) • **Clean-DB QA:** Nayana (`@Nayana`) • **Infra:** Prajwal B N (`@Prajwal-BN`)
> **Scope:** Standalone Manager POS (`manager-pos/dist` + Tauri v2 Kiosk), `urqr-server` (`prod` profile), `urqr-bridge` (Go `CGO_ENABLED=0`), and Docker backing services (`postgres`, `redis`, `centrifugo`).

---

## 1. Environment & Secrets Matrix

### 1.1 `urqr-server` (`--spring.profiles.active=prod`)

Defined in `backend/urqr-server/src/main/resources/application-prod.properties`. All placeholders below have **no fallback defaults** — startup fails fast if any required variable is missing.

| Env Var | Spring Property | Purpose / Notes |
| --- | --- | --- |
| `DB_URL` | `spring.datasource.url`, `spring.flyway.url` | JDBC PostgreSQL URL (e.g. `jdbc:postgresql://127.0.0.1:5434/urqr`) |
| `APP_DB_USER` | `spring.datasource.username` | Runtime RLS-enforced PostgreSQL role (`urqr_app`) |
| `APP_DB_PASSWORD` | `spring.datasource.password`, `spring.flyway.placeholders.appDbPassword` | Required runtime DB password (no default) |
| `DB_MIGRATION_USER` | `spring.flyway.user` | Flyway migration role (`urqr`) |
| `DB_MIGRATION_PASSWORD` | `spring.flyway.password` | Required Flyway migration password (no default) |
| `REDIS_URL` | `spring.data.redis.url` | Redis connection URL (e.g. `redis://127.0.0.1:6379/0`) |
| `CENTRIFUGO_API_URL` | `app.centrifugo.api-url` | Centrifugo HTTP publish API (e.g. `http://127.0.0.1:8000/api`) |
| `CENTRIFUGO_API_KEY` | `app.centrifugo.api-key` | Server HTTP API key (must match Centrifugo `config.json`) |
| `CENTRIFUGO_TOKEN_SECRET` | `app.centrifugo.token-hmac-secret` | HMAC secret for client/subscription JWTs (`300s` TTL) |
| `JWT_PRIVATE_KEY` | `app.jwt.rsa.private-key` | RSA private key (PEM/Base64) for access tokens |
| `JWT_PUBLIC_KEY` | `app.jwt.rsa.public-key` | RSA public key (PEM/Base64) for access token verification |
| `PLATFORM_ADMIN_USERNAME` | `app.platform-admin.username` | Platform admin username (no default) |
| `PLATFORM_ADMIN_PASSWORD` | `app.platform-admin.password` | Platform admin password (no default) |
| `CORS_ALLOWED_ORIGINS` | `app.security.cors.allowed-origins` | Explicit comma-separated HTTPS/Tauri origins (no localhost defaults) |

Production profile also enforces:
- `springdoc.api-docs.enabled=false` and `springdoc.swagger-ui.enabled=false` (disables `/v3/api-docs` and `/swagger-ui`).
- `spring.jpa.hibernate.ddl-auto=validate`, `spring.jpa.show-sql=false`.
- `server.error.include-message=never`, `server.error.include-stacktrace=never`.
- `management.endpoints.web.exposure.include=health,info`, `management.endpoint.health.show-details=never`.

### 1.2 Frontend (`manager-pos/dist`) & `urqr-bridge`

| Component | Env Var | Example / Default | Purpose |
| --- | --- | --- | --- |
| Frontend Build | `VITE_API_BASE_URL` | `/api/v1` (or `https://pos.example.com/api/v1`) | API base URL baked into `manager-pos/dist` |
| `urqr-bridge` | `BRIDGE_PORT` | `9090` | HTTP `/health`, `/ready`, `/status` port |
| `urqr-bridge` | `WS_PORT` | `9101` | Local WebSocket print server port (`localhost`/`127.0.0.1`/`tauri://` only) |
| `urqr-bridge` | `PRINTER_HOST` | `127.0.0.1` | Thermal ESC/POS printer IP |
| `urqr-bridge` | `PRINTER_PORT` | `9100` | Thermal ESC/POS raw TCP port (`5ms` write deadline) |

---

## 2. SSL/TLS & Reverse-Proxy Configuration

Terminate TLS (`443`) at Nginx/Caddy in front of `manager-pos/dist`, `urqr-server` (`:8080`), and `centrifugo` (`:8000`):

```nginx
server {
    listen 443 ssl http2;
    server_name pos.example.com;

    ssl_certificate     /etc/ssl/certs/urqr-pos.crt;
    ssl_certificate_key /etc/ssl/private/urqr-pos.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    root /var/www/urqr/manager-pos/dist;
    index index.html;

    # Backend REST API
    location /api/v1/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Actuator health probes (restrict externally if desired)
    location /actuator/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
    }

    # Centrifugo WebSocket
    location /connection/websocket {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }

    # SPA fallback for /login, /pos/billing, /pos/dashboard, /pos/menu
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

> **Note:** `urqr-bridge` (`ws://127.0.0.1:9101`) runs **locally** on the counter terminal alongside the Tauri kiosk app and is never exposed through the public reverse proxy.

---

## 3. Startup Order

Start services strictly in this sequence:

1. **Docker Backing Services** (`postgres:5434`, `redis:6379`, `centrifugo:8000`/`9000`):
   ```powershell
   cd backend\urqr-server
   docker compose up -d postgres redis centrifugo
   docker compose ps
   ```
   Wait until all three containers report `Up (healthy)`.

2. **Backend JAR (`urqr-server`, `prod` profile)**:
   ```powershell
   cd backend\urqr-server
   .\mvnw.cmd -B package -DskipTests
   java -jar target\urqr-server-*.jar --spring.profiles.active=prod
   ```

3. **Frontend Production Build & Reverse Proxy**:
   ```powershell
   $env:VITE_API_BASE_URL = "/api/v1"
   pnpm --dir frontend run build
   ```
   Deploy `frontend/manager-pos/dist/` to the reverse proxy web root (or run `pnpm --dir frontend run preview` on `:4173` for local staging dry-run).

4. **`urqr-bridge` Print Daemon (Counter Terminal)**:
   ```powershell
   cd backend\urqr-bridge
   $env:CGO_ENABLED = "0"
   go build -o urqr-bridge.exe .
   .\urqr-bridge.exe
   ```

5. **Tauri v2 Desktop / Kiosk Build (Counter Terminal)**:
   ```powershell
   pnpm --dir frontend run tauri:build
   ```

---

## 4. Health Probes & Verification Checklist

| Component | Endpoint / Command | Expected Result |
| --- | --- | --- |
| Postgres | `docker compose ps` | `healthy` on `:5434` |
| Redis | `docker compose ps` | `healthy` on `:6379` |
| Centrifugo | `GET http://127.0.0.1:9000/health` | `200 OK` |
| Backend Readiness | `GET http://127.0.0.1:8080/actuator/health/readiness` | `200 {"status":"UP"}` |
| Backend Liveness | `GET http://127.0.0.1:8080/actuator/health/liveness` | `200 {"status":"UP"}` |
| Swagger Disabled | `GET http://127.0.0.1:8080/v3/api-docs` & `/swagger-ui/index.html` | `404` in `prod` profile |
| `urqr-bridge` HTTP | `GET http://127.0.0.1:9090/health` & `/ready` | `200 {"status":"UP"}` / `{"status":"READY"}` |
| `urqr-bridge` WS | Origin `http://localhost:5173` / `tauri://localhost` | Allowed; external origins rejected |

---

## 5. Day 13–14 Hardening & Verification Snapshot (`Manjunatha-S` + `Bharath`)

- **Frontend Bundle, Fonts & Console Gate:** Replaced wildcard `lucide-react` import in `frontend/manager-pos/src/components/DataCard/Icon.tsx` with explicit imports (`vendor-icons` chunk reduced from `868.91 kB` to `26.34 kB` / `9.60 kB` gzip). Loaded Google Fonts asynchronously in `frontend/manager-pos/index.html` and gated `console.error`/`warn` behind `import.meta.env.DEV`.
- **Desktop Lighthouse (`--preset=desktop` on `:4173`):**
  - `/login`: **Performance `93` / Accessibility `100` / Best Practices `96` / SEO `91`**
  - `/pos/billing` *(unauth → `/login?redirect=%2Fpos%2Fbilling`)*: **Performance `99` / Accessibility `100` / Best Practices `96` / SEO `91`**
  - `/pos/dashboard` *(unauth → `/login?redirect=%2Fpos%2Fdashboard`)*: **Performance `91` / Accessibility `100` / Best Practices `96` / SEO `91`**
  - `/pos/menu` *(unauth → `/login?redirect=%2Fpos%2Fmenu`)*: **Performance `96` / Accessibility `100` / Best Practices `96` / SEO `91`**
  *(Note: CLI Lighthouse runs audit the `/login` shell because `accessToken` is in-memory; run Chrome DevTools Lighthouse in the same logged-in Incognito tab to audit authenticated DOM states.)*
- **Centrifugo Realtime Hardening:** Added bounded `eventId` deduplication (`MAX_SEEN_EVENT_IDS = 500`) in `centrifugoClient.ts`, prioritized `onToastHandler` before store subscriber updates, and capped stored orders (`MAX_STORED_ORDERS = 100`) in `centrifugoStore.ts`. Verified live 2-tab delivery on `:4173` preview + Docker `:8080` (`OUTBOX_ENABLED=true`) + Centrifugo `:8000`: toast (`New Order #ORD-GRA202612070003 • ₹63.00`) delivered in **`626 ms`** end-to-end from `POST /api/v1/orders 201` (with `0` application console errors/warnings).
- **`urqr-bridge` Go Hardening & Binary:** Replaced `logger.Fatalf` in HTTP server goroutine with graceful `wsServer.Stop` + `httpServer.Shutdown`, removed dead `webSocketHandler`, updated `GSFullCut()` to `GS V 0x00` (`{0x1D, 0x56, 0x00}`), kept `5ms` TCP write deadline, added `nil` logger / `stopped` lock guards in `heartbeat.go`, removed the `2.5%` GST fallback in `template.go`, and added `TestIsAllowedWSOrigin` in `ws/ws_test.go`. Verified `go test ./...` (`100%` pass across `urqr-bridge`, `printer`, `ws`), built `backend/urqr-bridge/urqr-bridge.exe` (`CGO_ENABLED=0`), and verified live HTTP probes (`:9090/health` → `{"status":"UP","service":"urqr-bridge"}`, `:9090/ready` → `{"status":"READY"}`).
- **Day 14 Playwright Suite (`qa/evidence/playwright-summary.*`):** Ran all 9 specs (`38` cases) on `:4173` (`POS-Counter-1366x768` & `POS-Desktop-1920x1080`, `--workers=1`): **`38 / 38 passed`** (`19/19` on `1366x768`, `19/19` on `1920x1080`, `4.9m`).
- **Day 14 Live 50-VU k6 Load (`qa/evidence/k6-summary.*`):** Ran `qa/k6-tests/day10-centrifugo-50vu.js` via Docker `grafana/k6` against live `:8080` & `:8000`: **`2,903` requests**, **`0.00%` errors**, `realtime_token p(95) = 165.57 ms` (`<500 ms` PASS), `ws_connecting p(95) = 68.01 ms` / `ws_session_duration p(95) = 373.97 ms` (`<500 ms` PASS), `http_req_duration p(95) = 301.83 ms` (`+1.83 ms` over `300 ms`), `daily_sales_duration p(95) = 373.09 ms` (`>250 ms`).
- **Release Packaging & `prod` Profile Dry-Run:** Built `backend/urqr-server/target/urqr-server-0.0.1-SNAPSHOT.jar` (`.\mvnw.cmd -B package -DskipTests`), `frontend/manager-pos/dist`, and `backend/urqr-bridge/urqr-bridge.exe`. Verified `prod` profile fail-fast (exits immediately when env vars are missing) and live `prod` dry-run on `:18080` against Docker Postgres/Redis/Centrifugo: `/actuator/health/readiness` → `200 {"status":"UP"}`, `/actuator/health/liveness` → `200 {"status":"UP"}`, `/v3/api-docs` & `/swagger-ui/index.html` blocked (`500`, Swagger disabled). *(Note: `pnpm --dir frontend run tauri:build` requires Rust/`cargo`, which is not installed on this Windows host.)*

---

## 6. Rollback Steps

1. **Stop Application Processes:**
   - Send `SIGINT`/`SIGTERM` to `urqr-bridge` (triggers graceful `wsServer.Stop` + `httpServer.Shutdown`) and `urqr-server`.
2. **Restore Previous Known-Good Artifacts:**
   - Revert `frontend/manager-pos/dist/` to the previous release tarball.
   - Start the previous `urqr-server-*.jar` and `urqr-bridge.exe` binaries.
3. **Database Rollback (if a migration was applied):**
   - Restore the pre-release `pg_dump` snapshot into PostgreSQL before restarting `urqr-server`, as Flyway migrations are forward-only.
4. **Re-Verify:**
   - Confirm `GET /actuator/health/readiness` returns `200 {"status":"UP"}`, `GET :9090/ready` returns `200 {"status":"READY"}`, and the 4 frontend routes (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`) load cleanly.

# URQR Sprint 2 Infrastructure & Analytics Runbook (`v0.2.0`)

> **Owner:** Prajwal B N (`@Prajwal-BN`) • **Verified On:** `develop` (`467b72d`)

---

## 1. Local Docker Compose Services (`backend/urqr-server/docker-compose.yaml`)

| Service | Image | Host Port → Container Port | Memory Limit | Restart Policy | Healthcheck |
| --- | --- | --- | --- | --- | --- |
| `postgres` | `postgres:18.7-alpine` | `127.0.0.1:${POSTGRES_PORT:-5434}:5432` | `512m` | `unless-stopped` | `pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}` (`5s` / `10` retries) |
| `redis` | `redis:8.2.11-alpine` | `127.0.0.1:${REDIS_PORT:-6379}:6379` | `128m` | `unless-stopped` | `redis-cli ping` (`5s` / `10` retries) |
| `centrifugo` | `centrifugo/centrifugo:v6.10.3` | `8000:8000` (API/WS), `9000:9000` (Metrics/Health) | `128m` | `unless-stopped` | `wget -qO- http://127.0.0.1:9000/health` (`5s` / `10` retries) |

### Startup & Health Commands
```powershell
cd backend\urqr-server
docker compose up -d postgres redis centrifugo
docker compose ps
```

---

## 2. Spring Boot API & Actuator Probes (`backend/urqr-server/src/main/resources/application.properties`)
- **HTTP Port:** `8080` (`API_PORT`)
- **Exposed Actuator Endpoints:** `management.endpoints.web.exposure.include=health,info`
- **Probes:** `management.endpoint.health.probes.enabled=true` with `show-details=never`:
  - `GET http://127.0.0.1:8080/actuator/health` → `200` `{"groups":["liveness","readiness"],"status":"UP"}`
  - `GET http://127.0.0.1:8080/actuator/health/readiness` → `200` `{"status":"UP"}`
  - `GET http://127.0.0.1:8080/actuator/health/liveness` → `200` `{"status":"UP"}`
- **Flyway Migrations:** `21` migrations (`V1`–`V21` including `V15__fix_seeded_manager_bcrypt_hash.sql`) validated cleanly in `flyway_schema_history`.

---

## 3. Centrifugo Realtime & Week 2 Environment Variables

| Env Var | Property | Default / Purpose |
| --- | --- | --- |
| `POSTGRES_PORT` | `spring.datasource.url` | `5434` (local Docker Postgres) |
| `APP_DB_USER` / `APP_DB_PASSWORD` | `spring.datasource.*` | Runtime RLS-enforced app role (`urqr_app`) |
| `DB_MIGRATION_USER` / `DB_MIGRATION_PASSWORD` | `spring.flyway.*` | Flyway migration role (`urqr`) |
| `REDIS_URL` | `spring.data.redis.url` | `redis://localhost:6379/0` |
| `CENTRIFUGO_API_URL` | `app.centrifugo.api-url` | `http://localhost:8000/api` |
| `CENTRIFUGO_API_KEY` | `app.centrifugo.api-key` | Server HTTP publish key (matches `config.json`) |
| `CENTRIFUGO_TOKEN_SECRET` | `app.centrifugo.token-hmac-secret` | HMAC secret for client/subscription tokens (`300s` TTL) |
| `OUTBOX_ENABLED` | `app.outbox.enabled` | Set `true` in live runtime to relay `order.created`, `order.paid`, `order.status_changed`, `catalog.updated` |
| `HOTEL_UPI_ID` | `urqr.hotel.upi-id` | Hotel VPA for UPI QR/intent generation (`prajju16vk-2@okaxis`) |
| `CORS_ALLOWED_ORIGINS` | `app.security.cors.allowed-origins` | `http://localhost:5173` (add preview/prod origins as needed) |

---

## 4. Verification Snapshot (`develop`)
- **Docker Stats (Under 150-Request Concurrent Burst, `p95 = 294ms`):**
  - `postgres`: `3.31% CPU`, `98.95MiB / 512MiB` (`19.33%`), `17` active connections
  - `redis`: `0.71% CPU`, `25.7MiB / 128MiB` (`20.07%`), `1.32M` used memory
  - `centrifugo`: `0.11% CPU`, `68.43MiB / 128MiB` (`53.46%`)
- **Analytics Unit/Controller Suite:** `.\mvnw.cmd test -Dtest=DailySalesControllerTest,DailySalesServiceTest -DforkCount=0` → `5/5` passed (`BUILD SUCCESS`).
- **Day 12 Stage 2 Live 50-VU Load + Centrifugo Snapshot (`1,000` HTTP requests, `p95 = 13.55ms`, `50/50` WS `p95 = 4.6ms`, `0%` errors):**
  - `postgres`: `1.75% CPU`, `89.09MiB / 512MiB` (`17.40%`), `1` active connection, `max_active_query_ms = 0.00` (`0` OOMs, `0` slow queries `>50ms`)
  - `redis`: `0.75% CPU`, `6.051MiB / 128MiB` (`4.73%`)
  - `centrifugo`: `0.10% CPU`, `30.5MiB / 128MiB` (`23.83%`)
- **Seeded Hotel ID for `dev-seed.sql`:** `a0000000-0000-0000-0000-000000000001` (`Grand Horizon Hotel & Restaurant`).

---

## 5. Stage 3 & Stage 4 Verification (Sanitized Snapshot & CI)
- **Sanitized Repeatable DB Snapshot:** [`docs/database/sprint2_sanitized_snapshot.sql`](database/sprint2_sanitized_snapshot.sql)
  - Generated via `pg_dump -U urqr -d urqr --schema-only --no-owner --no-privileges` from `urqr-server-postgres-1` (`postgres:18.7-alpine`).
  - Flyway schema verified at `installed_rank = 21` (`V21__record_manual_order_refunds.sql`, `success = t`), with zero PII/credentials included.
  - Repeatable local seed target: `dev-seed.sql` with `hotel_id = a0000000-0000-0000-0000-000000000001` (`Grand Horizon Hotel & Restaurant`).
- **Docker Compose Healthy Baseline:** `postgres` (`:5434`), `redis` (`:6379`), and `centrifugo` (`:8000` / `:9000`) all verified `Up (healthy)`.
- **CI Pipelines Confirmed Green (`4/4` on `467b72d`):** `URQR CI Pipeline`, `URQR QA API Newman Pipeline`, `URQR QA Performance Pipeline`, and `Stack Compliance — Ban Kafka, Kubernetes & Microservices`.

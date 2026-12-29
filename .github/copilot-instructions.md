# GitHub Copilot Instructions — URQR

Follow the shared engineering contract in `AGENTS.md` at the repository root:

- **Backend (`backend/urqr-server`)**: Java 21, Spring Boot, Spring Modulith (`com.nelja.urqr.*`), PostgreSQL 18 with Row-Level Security (`app.current_hotel_id`), Redis, Centrifugo, and sequential Flyway migrations (`V<N>__*.sql`). Never edit applied migrations. Respect Spring Modulith module boundaries (`package-info.java` `allowedDependencies`) and verify with `ModularityTests`.
- **Frontends (`frontend/`)**: pnpm monorepo (`manager-pos`, `apps/customer-web`, `apps/admin-web`, `packages/*`). Keep `tsc -b`, ESLint, Vitest, and Vite builds green.
- **Thermal Print Bridge (`backend/urqr-bridge`)**: Go WebSocket ESC/POS bridge. Keep default `BRIDGE_BIND_HOST=127.0.0.1` and `allowedWSHosts` restrictions intact.
- **Critical Business Invariants**:
  - Preserve **chair-lock & session isolation** (customer/waiter/manager chair orders lock the chair until vacated/settled).
  - Never allow cancelling `SERVED` + `PAID` orders without an explicit Manager refund workflow.
  - Keep security fail-closed: never synthesize fallback UPI VPAs (`hotel@upi`), require signed `qr_token`/`t` or `X-Chair-Session` on public QR endpoints, and keep `/actuator/prometheus` restricted to `PLATFORM_ADMIN`.
- **Verification**:
  - Backend: `$env:MAVEN_OPTS="-Xmx256m"; .\backend\urqr-server\mvnw.cmd -f .\backend\urqr-server\pom.xml test`
  - Go bridge: `cd backend\urqr-bridge && go test ./...`
  - Frontend: `pnpm --dir frontend --filter customer-web test`, `pnpm --dir frontend --filter ./apps/admin-web test`, `pnpm --dir frontend test`, `pnpm --dir frontend build`

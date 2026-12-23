# URQR Engineering & AI Agent Contract

This file is the shared engineering contract for all AI agents (Antigravity, ChatGPT Business / Codex, GitHub Copilot) and human contributors working on `PrajuNelja/URQR`.

## 1. Repository Architecture
- **Backend (`backend/urqr-server`)**: Java 21 + Spring Boot + Spring Modulith (`com.nelja.urqr.*`) + PostgreSQL 18 + Redis + Centrifugo.
  - Modules must remain cleanly decoupled; cross-module communication uses public module APIs or Spring application events / transactional outbox.
  - Multi-tenancy uses **PostgreSQL Row-Level Security (RLS)** via `app.current_hotel_id` / `app.current_user_id`. Never bypass tenant scoping in queries or native SQL.
  - **Flyway migrations** (`src/main/resources/db/migration`): Strictly sequential `V<N>__<description>.sql`. Never edit an already-applied migration; always add a new version.
- **Frontends (`frontend/`)**: pnpm monorepo (`manager-pos`, `customer-web`, `apps/admin-web`, `apps/waiter-tablet`, `apps/kitchen-kds`, `packages/*`).
  - Keep TypeScript strict (`tsc --noEmit`), Vitest passing, and Vite production builds green.
- **Thermal Print Bridge (`backend/urqr-bridge`)**: Go WebSocket ESC/POS bridge. Default bind must stay `127.0.0.1:9101` unless explicitly configured.

## 2. Critical Business Invariants (Do Not Break)
- **Chair-Lock & Session Isolation**:
  - When a customer places an order from a chair QR, or when a manager/waiter places an order directly for a chair, that chair is locked to its active session until the waiter vacates the chair / payment settles.
  - Never allow another device or browser to hijack an occupied chair session.
- **Order Cancellation Guard**:
  - Orders that are `SERVED` + `PAID` must never be cancelled without an explicit Manager refund workflow.
- **Fail-Closed Security**:
  - Never synthesize fallback UPI VPAs (e.g., `hotel@upi`) in production code paths; reject with 400/409 if not configured.
  - Public QR endpoints must require a valid signed `qr_token`/`t` secret or valid `X-Chair-Session`.
  - Never commit `.env`, private keys, or live payment/DB credentials.

## 3. Build, Test & Verification Commands
Run from repo root `p:\URQR` (on low-memory Windows hosts, keep JVM/Node memory flags):

### Backend (Java / Maven)
```powershell
$env:MAVEN_OPTS = "-Xmx384m -XX:TieredStopAtLevel=1 -XX:CICompilerCount=1"
.\backend\urqr-server\mvnw.cmd -f .\backend\urqr-server\pom.xml test
```

### Go Print Bridge
```powershell
Set-Location backend\urqr-bridge
go test ./...
```

### Frontend (pnpm)
```powershell
$env:NODE_OPTIONS = "--max-old-space-size=1024"
pnpm --dir frontend test
pnpm --dir frontend build
```

## 4. Git & CI Workflow
- Default integration branch: `develop`. Production branch: `main`.
- Never force-push `develop` or `main`.
- Every PR/push to `develop` or `main` must pass `URQR CI Pipeline` before merging.

# URQR Engineering & Multi-Agent Contract

This file is the shared engineering contract for all AI agents (**Antigravity**, **ChatGPT Business**, **Codex**, **GitHub Copilot**, **Cursor**) and human contributors working on `PrajuNelja/URQR`.

## 1. Repository Architecture & Hard Stack Boundaries
- **Backend (`backend/urqr-server`)**: Java 21 + Spring Boot 4.1.2 + Spring Modulith (`com.nelja.urqr.*`) + PostgreSQL 18.7 + PgBouncer + Redis 8.2.11 + Centrifugo 6.10.x.
  - Modules (`analytics`, `auth`, `billing`, `common`, `config`, `customer`, `device`, `kitchen`) must remain cleanly decoupled; cross-module communication uses public module APIs (`common.access`, etc.) or Spring application events / the PostgreSQL `FOR UPDATE SKIP LOCKED` transactional outbox (`billing.outbox`).
  - Multi-tenancy uses **PostgreSQL Row-Level Security (RLS)** via transaction-local session context (`urqr_app` non-owner role). Never bypass tenant scoping in queries or native SQL.
  - **Flyway migrations** (`src/main/resources/db/migration`): Strictly sequential `V<N>__<description>.sql`. Never edit an already-applied migration; always add a new version. Hibernate runs with `ddl-auto=validate`.
- **Frontends (`frontend/`)**: pnpm monorepo.
  - Active POS/Waiter/Kitchen app: `frontend/manager-pos` (plus Tauri v2 desktop wrapper in `frontend/src-tauri`). Note: `frontend/apps/manager-pos` is a placeholder only.
  - Other active apps & packages: `frontend/apps/customer-web`, `frontend/apps/admin-web`, `frontend/apps/Kitchen_Display_System`, `frontend/packages/*` (`types`, `ui`, `config`).
  - Keep TypeScript strict (`tsc --noEmit`), ESLint, Vitest, and Vite production builds green across `manager-pos`, `customer-web`, and `admin-web`.
- **Thermal Print Bridge (`backend/urqr-bridge`)**: Go 1.27.4 single-process WebSocket ESC/POS bridge. Default bind must stay `127.0.0.1:9101` (`:9090` HTTP health/ready/status) unless explicitly configured.
- **Banned Stack (Enforced by `.github/workflows/stack-compliance.yml`)**:
  - **NEVER** introduce Apache Kafka, Kubernetes manifests/clients, or microservices infrastructure (Istio, Linkerd, Spring Cloud Gateway/Netflix/OpenFeign, gRPC cross-service).

## 2. Critical Business Invariants (Do Not Break)
- **Chair-Lock & Session Isolation**:
  - When a customer places an order from a chair QR, or when a manager/waiter places an order directly for a chair, that chair is locked to its active session until the waiter vacates the chair / payment settles.
  - Never allow another device or browser to hijack an occupied chair session.
- **Order Cancellation Guard**:
  - Orders that are `SERVED` + `PAID` must never be cancelled without an explicit Manager refund workflow.
  - `TAKEAWAY` orders past `PREPARING` / `READY` / `SERVED` must not be cancelled via standard customer/POS cancel paths.
- **Fail-Closed Security**:
  - Never synthesize fallback UPI VPAs (e.g., `hotel@upi`) in production code paths; reject with `400`/`409` if not configured.
  - Public QR endpoints must require a valid signed `qr_token`/`t` secret or valid `X-Chair-Session`.
  - Never commit `.env`, `.env.prod`, private keys, or live payment/DB credentials.

## 3. Multi-Agent Task & Contract Division
Divide work strictly by agent strength to prevent overlapping edits and maximize output quality:

| Agent | Role | Owned Tasks & Strengths | Verification Contract |
|---|---|---|---|
| **Antigravity** | **Local Full-Stack Lead & Live Verifier** | Cross-layer features (Flyway + Spring Modulith + Go bridge + React/TS), complex debugging, multi-file refactors, local Docker/PgBouncer parity, and live Chrome DevTools (`browser` subagent) UI/E2E verification. | Must run relevant `mvnw`, `pnpm`, `go test`, and browser/E2E checks before reporting completion. |
| **ChatGPT Business** | **Principal Architect, Security & Spec Strategist** | Deep architecture & threat modeling, ADR authoring (`docs/decisions/`), API/DB contract design (`API_CONTRACT.md`), invariant audits (Section 2), QA test-plan design, and structured PR/release reviews. | Produces reviewed specs, ADRs, and review checklists; never commits unverified code directly to `develop`/`main`. |
| **Codex** | **Async Cloud/CLI Coding & Test-Matrix Engineer** | Autonomous scoped feature/fix PRs on `PrajuNelja/URQR` branches, parallel test-suite generation (JUnit/Testcontainers, Vitest, Playwright, Newman), and isolated module refactors. | Never push directly to `develop`/`main`; deliver scoped PRs with passing `URQR CI Pipeline` + `Stack Compliance` checks. |
| **GitHub Copilot & Cursor** | **Inline Editor & Micro-Refactor Assist** | Fast in-editor completions, single-file edits, type fixes, and unit test scaffolding following `.cursor/rules/project.mdc` and `.editorconfig` (UTF-8, LF, 2-space default, 4-space Java). | Keep edits local; rely on Antigravity or CI for full cross-app verification. |

## 4. Build, Test & Verification Commands
Run from repo root `p:\URQR` (on low-memory Windows hosts, always keep JVM/Node memory flags):

### Backend (Java / Maven)
```powershell
$env:MAVEN_OPTS = "-Xmx384m -XX:TieredStopAtLevel=1 -XX:CICompilerCount=1"
.\backend\urqr-server\mvnw.cmd -f .\backend\urqr-server\pom.xml test
```

### Go Print Bridge
```powershell
$env:GOTOOLCHAIN = "local"
Set-Location backend\urqr-bridge
go mod verify; go vet ./...; go test -p 1 ./... -count=1
```

### Frontend (pnpm — matches `ci.yml`)
```powershell
$env:NODE_OPTIONS = "--max-old-space-size=1024"
pnpm --dir frontend run typecheck
pnpm --dir frontend --filter customer-web run typecheck
pnpm --dir frontend --filter admin-web run typecheck
pnpm --dir frontend run lint
pnpm --dir frontend --filter customer-web run lint
pnpm --dir frontend --filter admin-web run lint
pnpm --dir frontend run test:run --maxWorkers=1
pnpm --dir frontend --config.verify-deps-before-run=false --filter customer-web test:run --maxWorkers=1
pnpm --dir frontend --config.verify-deps-before-run=false --filter admin-web test:run --maxWorkers=1
pnpm --dir frontend run build
pnpm --dir frontend --filter customer-web run build
pnpm --dir frontend --filter admin-web run build
```

## 5. Git, Documentation & CI Workflow
- Default integration branch: `develop`. Production branch: `main`.
- Never force-push `develop` or `main`.
- Record significant architectural or operational decisions in `docs/decisions/`.
- Every PR/push to `develop` or `main` must pass `URQR CI Pipeline`, `Stack Compliance`, and `@PrajuNelja` (`CODEOWNERS`) approval before merging.

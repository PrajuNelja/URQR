# Task 4: isolated Blue/Green rehearsal

## Scope and limitations

This opt-in rehearsal reuses the already isolated Task 3 Docker QA project (NOT the original local stack, staging, VPS or production). It starts a new QA Nginx router on loopback port 18082 and one additional Spring Boot container from either the exact QA API image (same mode) or the verified earlier local API image (distinct mode). The real QA readiness endpoint passes through the router. Green has automatic Flyway migrations, the outbox and new KOT dispatcher capture disabled and is reachable through the router only for GET readiness testing; business endpoints are not routed. The original same-image mode tests switching mechanics. Distinct mode reuses the earlier local image but injects only the isolated QA API environment. It verifies different artifact IDs; it does not infer a Git commit from an image ID. It rehearses readiness of the earlier local image against the newer QA schema, not production migration execution or a complete upgrade. A candidate may perform ordinary application startup/database checks in the isolated QA database. Proceed only with separate authorization to run the lab.

The existing production Compose, Nginx, deploy script, applications and volumes are untouched. Nothing here changes existing DNS, certificates or live traffic. A graceful Nginx reload allows old workers to finish requests, but this exercise does NOT establish zero downtime across business requests, payment/websocket continuity or full production readiness. Before a live rollout, review immutable versioned frontend assets, backward-compatible migrations, shared worker coordination/ownership, candidate smoke tests including business APIs, old-worker draining, capacity, release locking and authorization; establish Task 5 CI gates and staging acceptance. Initial conversion of the current production ingress may itself require a planned maintenance window.

## Prerequisites

- Existing local Docker Desktop / Unix socket and a running **urqr-task3-qa-<8hex>** isolated project with image **urqr-task3-qa-api:<8hex>** and api/postgres/redis/centrifugo on its default network.
- Node.js 20+ and Bash (Git Bash is suitable on Windows). Run from the URQR repo root.
- Free local port 18082 and sufficient memory for an additional backend (container limit 1 GiB). The existing Nginx image may need to be pulled.
- Runner copies only filtered application configuration from the isolated QA container into the candidate using Compose stdin; it does not print or persist environment values to a file. Docker necessarily retains runtime container configuration locally. Do not run with shell tracing or inspect/copy raw environment output.
- Existing QA project and this runner's temporary state must remain available during the test. The runner rejects remote contexts, production project names, unexpected network ownership, image tag drift and existing active lab containers.

## Distinct artifact rehearsal (authorized local QA only)

First clean up any existing Task 4 rehearsal, then initialize the distinct mode:

```bash
bash infrastructure/deployment/blue-green/deploy-blue-green.sh cleanup urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/deploy-blue-green.sh init-distinct urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/test-blue-green.sh urqr-task3-qa-00a00563
```

The original local API must be running with the expected urqr-server-api image and ownership labels. The earlier container is used only to obtain its image identity and local Compose ownership metadata; it is not stopped, connected to the rehearsal network, or otherwise modified. Candidate startup configuration comes exclusively from the isolated Task 3 QA API. Verify the existing V59 migration record before and after. The candidate has Flyway migrations disabled; schema compatibility is not guaranteed by readiness alone. If it fails, Blue remains active. Actual production migration policy and business transactions remain separate acceptance gates.

## Usage (only after permission to run the lab)

```bash
bash infrastructure/deployment/blue-green/test-blue-green.sh static-check
bash infrastructure/deployment/blue-green/deploy-blue-green.sh init urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/deploy-blue-green.sh status urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/test-blue-green.sh urqr-task3-qa-00a00563
```

Replace the example suffix with the actual isolated Task 3 QA project suffix. The test starts with Blue active; it switches to healthy Green, rolls back to Blue, stops the owned Green container and confirms a rejected Green promotion leaves Blue healthy. A separate process sends repeated readiness requests through the router while transitions happen and requires zero failed samples and both observed slots. It intentionally leaves Green stopped and Blue routed. Direct QA Manager POS and original URQR app ports are unaffected.

Manual switch/rollback are available while both slots are healthy:

```bash
bash infrastructure/deployment/blue-green/deploy-blue-green.sh promote urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/deploy-blue-green.sh rollback urqr-task3-qa-00a00563
```

Status/cleanup:

```bash
bash infrastructure/deployment/blue-green/deploy-blue-green.sh status urqr-task3-qa-00a00563
bash infrastructure/deployment/blue-green/deploy-blue-green.sh cleanup urqr-task3-qa-00a00563
```

Cleanup removes only matching, ownership-checked lab router and Green containers and their temp route/owner files; it does not remove the existing QA project, shared QA network or volumes. Use cleanup then init to start a fresh rehearsal. State is stored in the OS temporary directory under the lab project name, with an exclusive filesystem lock. If interrupted and the lock remains, verify all runner processes stopped before manually deleting only that temp lock directory. If route restoration cannot be verified, stop and review the isolated router; do not claim success.

## Evidence and acceptance

- Initial Blue readiness, candidate readiness, observed response slot header, accepted switch, rollback, rejected stopped-candidate promotion, original Blue readiness after rejection.
- Browser/PowerShell endpoint: http://127.0.0.1:18082/actuator/health/readiness ; response header X-URQR-BG-Slot identifies the target. Other routes return 404 intentionally.
- A successful rehearsal supports infrastructure-level QA only. Production deployment, CI business gates, version changes, frontend assets, business continuity and live VPS acceptance remain pending.

## Reference

- Docker Compose merge: https://docs.docker.com/reference/compose-file/merge/
- Nginx control/reload: https://nginx.org/en/docs/control.html

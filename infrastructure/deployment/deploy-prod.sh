#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${1:-.env.prod}"
COMPOSE_FILE="docker-compose.prod.yaml"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found. Copy .env.prod.example to $ENV_FILE and fill production secrets first."
  exit 1
fi

if grep -qE 'CHANGE_ME|replace-with|example' "$ENV_FILE"; then
  echo "WARNING: $ENV_FILE still contains placeholder values. Replace all placeholders before exposing to production."
fi

echo "==> Validating $COMPOSE_FILE..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" config -q

echo "==> Building and starting production stack..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --build --remove-orphans

echo "==> Waiting for backend health on :8080..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:8080/actuator/health" >/dev/null 2>&1; then
    echo "OK: urqr-server is healthy."
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps
    exit 0
  fi
  sleep 2
done

echo "ERROR: Backend did not become healthy within 60s."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" logs --tail=80
exit 1

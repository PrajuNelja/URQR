#!/usr/bin/env bash
# Explicit local QA failed-candidate rehearsal. Stops only the owned Green container.
set -euo pipefail
directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${1:-}" == "static-check" && "$#" -eq 1 ]]; then
    exec bash "$directory/deploy-blue-green.sh" static-check
fi
if [[ "$#" -ne 1 ]]; then
    echo "Usage: test-blue-green.sh urqr-task3-qa-<8hex> (run init first)"
    exit 2
fi
exec bash "$directory/deploy-blue-green.sh" test "$1"

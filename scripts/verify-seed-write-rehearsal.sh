#!/usr/bin/env bash
# Reproducible §10 gate: seed --write against a real disposable PostgreSQL.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
exec bash scripts/with-postgres-service.sh -- bash -c '
  set -euo pipefail
  export SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL="$SOYMUTDB_TEST_DATABASE_URL"
  exec apps/api/.venv/bin/python scripts/verify-seed-write-rehearsal.py
'

#!/usr/bin/env bash
# Drops and recreates the bot's tables in POSTGRES_DB, then reseeds synthetic data.
# Does NOT touch the n8n database. Synthetic data only, so this is safe to run.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a
PSQL=(docker compose exec -T -e PGOPTIONS=--client-min-messages=warning postgres psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-survey}" -d "${POSTGRES_DB:-survey}" -q)
"${PSQL[@]}" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
"${PSQL[@]}" < db/schema.sql
"${PSQL[@]}" < db/seed.sql
echo "db reset: schema + seed applied to ${POSTGRES_DB:-survey}"

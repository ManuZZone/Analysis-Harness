#!/usr/bin/env bash
# Requires Docker, Python 3 and a built web image. Uses an isolated Compose project only.
set -euo pipefail
cd "$(dirname "$0")/.."
export COMPOSE_FILE="$PWD/tests/snapshot-compose.yaml" COMPOSE_PROJECT_NAME="snapshot-check-$$" COMPOSE_ENV_FILES=/dev/null
work=$(mktemp -d "${TMPDIR:-/tmp}/snapshot-check.XXXXXX")
trap 'docker compose down --volumes >/dev/null' EXIT
docker compose up -d --wait
raw(){ docker compose exec -T raw "$@"; }
raw psql -Xq -v ON_ERROR_STOP=1 -U postgres -d snapshot < local/raw-import-grants.sql
printf 'id,value\na,one\nb,two\n' > "$work/input.csv"
python3 local/export-snapshot.py csv "$work/input.csv" --at 2025-01-01T00:00:00Z --table readings > "$work/input.json"
docker compose exec -T upload node tests/snapshot-http.mjs < "$work/input.json"
[[ $(raw psql -XAt -U reader -d snapshot -c 'SELECT count(*) FROM readings') = 2 ]]
# Exercise the legacy restore against a fresh disposable raw DB, not the user's volume.
docker compose up -d --wait --force-recreate raw
raw psql -Xq -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'CREATE TABLE inventory(id integer PRIMARY KEY); INSERT INTO inventory VALUES(42);'
raw pg_dump -U postgres -Fc --schema=public --no-owner --no-acl postgres > "$work/source.dump"
if local/import-dump.sh "$work/source.dump" 2025-13-01T00:00:00Z > "$work/rejected.log" 2>&1; then exit 1; fi
local/import-dump.sh "$work/source.dump" 2025-01-01T00:00:00Z
[[ $(raw psql -XAt -U reader -d snapshot -c 'SELECT id FROM inventory') = 42 ]]
if local/import-dump.sh "$work/source.dump" 2025-01-01T00:00:00Z > "$work/duplicate.log" 2>&1; then exit 1; fi
printf 'Portable upload and PostgreSQL restore checks passed.\n'

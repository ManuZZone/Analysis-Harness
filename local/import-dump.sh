#!/usr/bin/env bash
# Install one trusted custom-format pg_dump archive in the empty local source.
set -euo pipefail
[[ $# = 2 && -f "$1" && "$2" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || { echo 'Usage: local/import-dump.sh /path/to/source.dump YYYY-MM-DDTHH:MM:SSZ' >&2; exit 2; }
file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; at="$2"; cd "$(dirname "$0")/.."
[[ "$(head -c 5 "$file")" = PGDMP ]] || { echo 'Expected pg_dump -Fc (custom archive).' >&2; exit 2; }
raw(){ docker compose exec -T raw "$@"; }
raw psql -Xq -v ON_ERROR_STOP=1 -U postgres -d snapshot < local/raw-import-grants.sql
if command -v sha256sum >/dev/null 2>&1; then
 checksum() { sha256sum "$1" | cut -d' ' -f1; }
elif command -v shasum >/dev/null 2>&1; then
 checksum() { shasum -a 256 "$1" | cut -d' ' -f1; }
else
 echo 'Missing sha256sum or shasum.' >&2; exit 127
fi
sha="$(checksum "$file")"
toc="$(raw mktemp /dev/shm/restore-list.XXXXXXXX)"
trap 'raw rm -f -- "$toc"' EXIT
raw pg_restore --list < "$file" | awk '!/ SCHEMA - public / && !/ COMMENT - SCHEMA public /' | raw sh -ec 'cat > "$1"' sh "$toc"
# Commit is sent only after restore generation and checksum verification succeed.
# A broken pipe, failed SQL command, or changed archive rolls back the session.
{
 cat <<'SQL'
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('workspace-snapshot-import'));
DO $$ BEGIN IF EXISTS(SELECT FROM _raw_meta.snapshot) OR EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) THEN RAISE EXCEPTION 'Source is not empty. Nothing replaced.'; END IF; END $$;
SQL
 raw pg_restore --use-list="$toc" --schema=public --no-owner --no-acl --file=- < "$file"
 [[ "$(checksum "$file")" = "$sha" ]] || exit 1
 cat <<'SQL'
DO $$ DECLARE t record; BEGIN FOR t IN SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') LOOP EXECUTE format('GRANT SELECT ON public.%I TO reader',t.relname); END LOOP; END $$;
INSERT INTO _raw_meta.snapshot(source_file,sha256,snapshot_at) VALUES(:'name',:'sha',:'at'::timestamptz);
COMMIT;
SQL
} | raw sh -ec 'export PGPASSWORD="$IMPORT_PASS"; exec psql -h 127.0.0.1 -Xq -v ON_ERROR_STOP=1 -U loader -d snapshot "$@"' sh --set=name="$(basename "$file")" --set=sha="$sha" --set=at="$at"
printf 'Installed %s (%s)\n' "$(basename "$file")" "$at"

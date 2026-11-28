#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname snapshot --set=reader="$READER_PASS" --set=loader="$IMPORT_PASS" <<'SQL'
CREATE ROLE reader LOGIN PASSWORD :'reader';
ALTER ROLE reader SET default_transaction_read_only=on;
CREATE ROLE loader LOGIN PASSWORD :'loader';
REVOKE ALL ON DATABASE snapshot FROM PUBLIC;
GRANT CONNECT ON DATABASE snapshot TO loader,reader;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO loader;
CREATE SCHEMA _raw_meta;
CREATE TABLE _raw_meta.snapshot(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), source_file text NOT NULL,sha256 text NOT NULL,snapshot_at timestamptz NOT NULL);
GRANT USAGE ON SCHEMA _raw_meta TO reader;
GRANT SELECT ON _raw_meta.snapshot TO reader;
SQL

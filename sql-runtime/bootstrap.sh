#!/bin/sh
# Executed as the postgres OS user inside ONE networkless, disposable container.
# The control/loader connection uses peer authentication; authored SQL never uses it.
set -eu
umask 077
export PGDATA=/var/lib/postgresql/data/cluster PGHOST=/var/run/postgresql LC_ALL=C
initdb --no-locale --encoding=UTF8 --auth-local=peer --auth-host=reject -D "$PGDATA" >/dev/null
printf '%s\n' 'local all postgres peer' 'local workspace analyst,stage_builder peer map=sandbox_client' 'local all all reject' > "$PGDATA/pg_hba.conf"
printf '%s\n' 'sandbox_client nobody analyst' 'sandbox_client daemon stage_builder' > "$PGDATA/pg_ident.conf"
pg_ctl -D "$PGDATA" -l /var/lib/postgresql/data/server.log -w start -o "-c listen_addresses='' -c max_connections=8 -c shared_buffers=16MB -c jit=off -c timezone=UTC" >/dev/null
psql -Xq -v ON_ERROR_STOP=1 -d postgres <<'SQL'
CREATE DATABASE workspace TEMPLATE template0;
REVOKE ALL ON DATABASE workspace FROM PUBLIC;
CREATE ROLE analyst LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE stage_builder LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE workspace TO analyst,stage_builder;
ALTER ROLE stage_builder SET search_path=pg_catalog;
ALTER ROLE stage_builder SET statement_timeout='60s';
ALTER ROLE analyst SET default_transaction_read_only=on;
ALTER ROLE analyst SET statement_timeout='60s';
ALTER ROLE analyst SET search_path=pg_catalog;
SQL
psql -Xq -v ON_ERROR_STOP=1 -d workspace <<'SQL'
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA agent_marts;
GRANT USAGE ON SCHEMA agent_marts TO analyst,stage_builder;
GRANT CREATE ON SCHEMA agent_marts TO stage_builder;
ALTER DEFAULT PRIVILEGES IN SCHEMA agent_marts GRANT SELECT ON TABLES TO analyst,stage_builder;
ALTER DEFAULT PRIVILEGES FOR ROLE stage_builder IN SCHEMA agent_marts GRANT SELECT ON TABLES TO analyst;
SQL
printf 'ready\n' > /var/lib/postgresql/data/ready
# PostgreSQL is intentionally not listening on TCP; the container lifetime bounds the work.
exec sleep 3600

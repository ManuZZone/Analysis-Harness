#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname workspace --set=app="$APP_PASS" --set=mart="$MART_PASS" <<'SQL'
CREATE ROLE app LOGIN PASSWORD :'app';
CREATE ROLE mart LOGIN PASSWORD :'mart';
REVOKE ALL ON DATABASE workspace FROM PUBLIC;
GRANT CONNECT ON DATABASE workspace TO app,mart;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO app;
CREATE SCHEMA agent_marts AUTHORIZATION mart;
GRANT mart TO app;
SQL

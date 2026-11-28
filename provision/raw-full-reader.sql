-- Optional psql script; supply -v reader_role=... -v loader_role=... on the source database.
\set ON_ERROR_STOP on
BEGIN;
ALTER ROLE :"reader_role" SET default_transaction_read_only=on;
GRANT CONNECT ON DATABASE :"DBNAME" TO :"reader_role";
GRANT USAGE ON SCHEMA public,_raw_meta TO :"reader_role";
GRANT SELECT ON ALL TABLES IN SCHEMA public,_raw_meta TO :"reader_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"loader_role" IN SCHEMA public,_raw_meta GRANT SELECT ON TABLES TO :"reader_role";
COMMIT;

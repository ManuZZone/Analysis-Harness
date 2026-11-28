BEGIN;
ALTER TABLE dashboard_views ADD COLUMN last_query_error jsonb;
ALTER TABLE conversation_messages ADD COLUMN dashboard_view_id uuid REFERENCES dashboard_views(id);
COMMIT;

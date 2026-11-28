BEGIN;
ALTER TABLE conversation_messages ADD COLUMN analysis_run_id uuid REFERENCES analysis_runs(id);
ALTER TABLE conversation_messages ADD COLUMN analysis_status text;
CREATE UNIQUE INDEX conversation_messages_run_status_idx ON conversation_messages(analysis_run_id,analysis_status) WHERE analysis_run_id IS NOT NULL;
COMMIT;

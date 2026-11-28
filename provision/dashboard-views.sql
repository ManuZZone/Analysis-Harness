BEGIN;
CREATE TABLE dashboard_views (
 id uuid PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 agent_job_id uuid NOT NULL UNIQUE REFERENCES harness_jobs(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 definition jsonb NOT NULL,
 sql text NOT NULL,
 content_hash text NOT NULL,
 run_id uuid REFERENCES analysis_runs(id),
 approved_at timestamptz,
 CHECK ((run_id IS NULL) = (approved_at IS NULL))
);
COMMIT;

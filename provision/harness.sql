BEGIN;
ALTER TABLE plans ADD COLUMN workflow_template jsonb;
CREATE TABLE harness_jobs (
 id uuid PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 plan_id uuid REFERENCES plans(id),
 result_plan_id uuid REFERENCES plans(id),
 handled_at timestamptz,
 error text
);
ALTER TABLE conversation_messages ADD COLUMN agent_job_id uuid UNIQUE REFERENCES harness_jobs(id);
CREATE TABLE dashboard_sources (
 plan_id uuid PRIMARY KEY REFERENCES plans(id),
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 source text NOT NULL,
 presentation jsonb NOT NULL
);
COMMIT;

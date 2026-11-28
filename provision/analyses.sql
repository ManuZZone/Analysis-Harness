BEGIN;
CREATE TABLE analysis_packages (
 id uuid PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 agent_job_id uuid NOT NULL REFERENCES harness_jobs(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 definition jsonb NOT NULL,
 renderer text NOT NULL,
 content_hash text NOT NULL,
 calculation_hash text NOT NULL,
 UNIQUE(agent_job_id)
);
CREATE TABLE analysis_runs (
 id uuid PRIMARY KEY,
 package_id uuid NOT NULL REFERENCES analysis_packages(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL CHECK(status IN ('preparing','review','starting','running','succeeded','failed')),
 approved_at timestamptz,
 finished_at timestamptz,
 snapshot jsonb NOT NULL,
 blueprint jsonb,
 execution_id text,
 data jsonb,
 error text
);
CREATE TABLE analysis_publication (
 conversation_id uuid PRIMARY KEY REFERENCES conversations(id),
 run_id uuid NOT NULL UNIQUE REFERENCES analysis_runs(id)
);
COMMIT;

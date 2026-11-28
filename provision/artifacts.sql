BEGIN;
CREATE TABLE IF NOT EXISTS conversation_artifacts (
 id uuid PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 agent_job_id uuid NOT NULL REFERENCES harness_jobs(id),
 path text NOT NULL,
 title text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('dashboard','workflow','sql','document','renderer','analysis')),
 content text NOT NULL,
 sha256 text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(agent_job_id,path)
);
COMMIT;

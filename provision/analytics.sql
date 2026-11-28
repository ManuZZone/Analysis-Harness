CREATE TABLE plans (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 prompt text NOT NULL,
 definition jsonb NOT NULL,
 workflow_id text,
 published_at timestamptz
);
CREATE TABLE runs (
 id uuid PRIMARY KEY,
 plan_id uuid NOT NULL REFERENCES plans(id),
 started_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz,
 snapshot jsonb NOT NULL,
 period_start date NOT NULL,
 period_end date NOT NULL,
 definition jsonb NOT NULL,
 dashboard_html text
);
CREATE TABLE aggregates (
 run_id uuid NOT NULL REFERENCES runs(id),
 metric text NOT NULL,
 bucket date NOT NULL,
 flow text NOT NULL,
 value bigint NOT NULL CHECK(value>=0),
 PRIMARY KEY(run_id,metric,bucket,flow)
);
CREATE TABLE run_metrics (
 run_id uuid NOT NULL REFERENCES runs(id),
 metric text NOT NULL,
 total bigint NOT NULL CHECK(total>=0),
 PRIMARY KEY(run_id,metric)
);
CREATE TABLE publication (
 plan_id uuid PRIMARY KEY REFERENCES plans(id),
 run_id uuid NOT NULL REFERENCES runs(id)
);

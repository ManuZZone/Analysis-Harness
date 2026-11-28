ALTER TABLE analysis_runs ADD COLUMN scheduled boolean NOT NULL DEFAULT false;

CREATE TABLE analysis_schedules (
 conversation_id uuid PRIMARY KEY REFERENCES conversations(id),
 package_id uuid NOT NULL REFERENCES analysis_packages(id) ON DELETE CASCADE,
 interval_hours integer NOT NULL CHECK(interval_hours > 0),
 next_at timestamptz NOT NULL,
 last_error text
);
CREATE INDEX analysis_schedules_due ON analysis_schedules(next_at);

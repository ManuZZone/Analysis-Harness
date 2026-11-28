CREATE TABLE source_import_schedule (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
 daily_time time, time_zone text, next_at timestamptz, requested boolean NOT NULL DEFAULT false,
 running boolean NOT NULL DEFAULT false, message text NOT NULL DEFAULT '',
 CHECK(NOT enabled OR (daily_time IS NOT NULL AND time_zone IS NOT NULL AND next_at IS NOT NULL))
);
-- An empty table means that scheduled source imports are not configured.

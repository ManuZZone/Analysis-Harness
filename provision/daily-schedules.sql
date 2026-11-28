ALTER TABLE analysis_schedules ADD COLUMN daily_time time, ADD COLUMN time_zone text,
 ADD CONSTRAINT daily_schedule_zone CHECK ((daily_time IS NULL) = (time_zone IS NULL));

CREATE FUNCTION analysis_next_daily(at_time time, zone text, after_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE STRICT AS $$
 SELECT min(candidate) FROM (
   SELECT (((after_at AT TIME ZONE zone)::date + offset_days + at_time) AT TIME ZONE zone) AS candidate
   FROM generate_series(0,1) AS offsets(offset_days)
 ) slots WHERE candidate > after_at
$$;

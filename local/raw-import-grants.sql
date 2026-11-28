-- Also applied to workspaces initialized before the upload endpoint existed.
GRANT USAGE ON SCHEMA public TO reader;
GRANT USAGE ON SCHEMA _raw_meta TO loader;
GRANT SELECT, INSERT ON _raw_meta.snapshot TO loader;

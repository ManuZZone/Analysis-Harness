ALTER TABLE dashboard_views ADD COLUMN approval_source_id uuid REFERENCES dashboard_views(id);

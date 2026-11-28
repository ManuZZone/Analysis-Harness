ALTER TABLE dashboard_pins ADD COLUMN current_view_id uuid REFERENCES dashboard_views(id);
CREATE INDEX dashboard_pins_current_view ON dashboard_pins ((COALESCE(current_view_id,view_id)));

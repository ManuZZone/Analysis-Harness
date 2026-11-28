BEGIN;
CREATE TABLE dashboard_pins (
 view_id uuid PRIMARY KEY REFERENCES dashboard_views(id),
 owner_id uuid NOT NULL REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;

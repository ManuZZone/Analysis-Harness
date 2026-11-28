BEGIN;
CREATE TABLE knowledge_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES app_users(id),
 title text NOT NULL CHECK (length(btrim(title)) > 0),
 content text NOT NULL CHECK (length(btrim(content)) > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_entries_owner_idx ON knowledge_entries(owner_id);
COMMIT;

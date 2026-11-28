CREATE TABLE conversation_handoffs (
 runtime_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 from_owner uuid NOT NULL REFERENCES app_users(id),
 to_owner uuid NOT NULL REFERENCES app_users(id),
 transferred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(from_owner <> to_owner)
);
CREATE INDEX conversation_handoffs_latest ON conversation_handoffs(conversation_id,transferred_at DESC);

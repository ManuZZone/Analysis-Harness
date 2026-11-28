BEGIN;
CREATE TABLE app_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 issuer text,
 subject text,
 email text NOT NULL UNIQUE,
 is_admin boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(issuer,subject),
 CHECK ((issuer IS NULL) = (subject IS NULL))
);
ALTER TABLE conversations ADD COLUMN owner_id uuid REFERENCES app_users(id);
ALTER TABLE conversations ALTER COLUMN owner_id SET NOT NULL;
CREATE INDEX conversations_owner_idx ON conversations(owner_id);
CREATE TABLE auth_flows (
 token_hash text PRIMARY KEY,
 state text NOT NULL,
 nonce text NOT NULL,
 verifier text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE app_sessions (
 token_hash text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES app_users(id),
 expires_at timestamptz NOT NULL
);
CREATE INDEX app_sessions_user_idx ON app_sessions(user_id);
COMMIT;

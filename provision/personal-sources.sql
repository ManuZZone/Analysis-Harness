CREATE TABLE personal_sources (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES app_users(id),
 name text NOT NULL,
 size integer NOT NULL CHECK (size BETWEEN 1 AND 100000000),
 received integer NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND size),
 created_at timestamptz NOT NULL DEFAULT now(),
 ready_at timestamptz
);
CREATE INDEX personal_sources_owner_ready ON personal_sources(owner_id,ready_at);
CREATE TABLE personal_source_parts (
 source_id uuid NOT NULL REFERENCES personal_sources(id) ON DELETE CASCADE,
 byte_offset integer NOT NULL CHECK (byte_offset >= 0),
 data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 4194304),
 PRIMARY KEY(source_id,byte_offset)
);

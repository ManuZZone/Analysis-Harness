CREATE TABLE message_attachments (
 id uuid PRIMARY KEY,
 message_id bigint NOT NULL REFERENCES conversation_messages(id),
 position integer NOT NULL,
 name text NOT NULL,
 mime_type text NOT NULL,
 size bigint NOT NULL,
 data bytea NOT NULL,
 UNIQUE(message_id,position)
);

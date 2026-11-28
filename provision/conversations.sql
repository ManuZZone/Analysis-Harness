BEGIN;
CREATE TABLE conversations (
 id uuid PRIMARY KEY,
 title text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE plans ADD COLUMN conversation_id uuid REFERENCES conversations(id);
CREATE TABLE conversation_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 conversation_id uuid NOT NULL REFERENCES conversations(id),
 role text NOT NULL CHECK(role IN ('user','assistant')),
 content text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 plan_id uuid REFERENCES plans(id)
);
INSERT INTO conversations(id,title,created_at)
 SELECT id,definition->>'title',created_at FROM plans;
UPDATE plans SET conversation_id=id;
INSERT INTO conversation_messages(conversation_id,role,content,created_at,plan_id)
 SELECT p.id,m.role,m.content,p.created_at,m.plan_id
 FROM plans p CROSS JOIN LATERAL (VALUES
  (1,'user',p.prompt,NULL::uuid),
  (2,'assistant',p.definition->>'explanation',p.id)
 ) AS m(position,role,content,plan_id)
 ORDER BY p.created_at,p.id,m.position;
COMMIT;

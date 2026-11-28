BEGIN;
ALTER TABLE conversations ADD COLUMN archived_at timestamptz, ADD COLUMN deleting_at timestamptz, ADD COLUMN deleted_at timestamptz;
COMMIT;

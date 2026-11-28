-- Run after the publishing transaction has applied any pin updates.
CREATE FUNCTION prune_superseded_dashboard_views() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 WITH RECURSIVE revisions AS (
   SELECT id,approved_at,approval_source_id,
     row_number() OVER(ORDER BY created_at DESC,id DESC) AS latest,
     row_number() OVER(PARTITION BY (approved_at IS NOT NULL) ORDER BY created_at DESC,id DESC) AS latest_by_state
   FROM dashboard_views WHERE conversation_id=NEW.conversation_id
 ), keep(id) AS (
   SELECT v.id FROM revisions v WHERE v.latest=1 OR (v.approved_at IS NOT NULL AND v.latest_by_state=1)
     OR EXISTS(SELECT 1 FROM dashboard_pins p WHERE v.id IN (p.view_id,p.current_view_id))
     OR EXISTS(SELECT 1 FROM conversation_messages m WHERE m.dashboard_view_id=v.id)
     OR EXISTS(SELECT 1 FROM dashboard_views other WHERE other.conversation_id<>NEW.conversation_id AND other.approval_source_id=v.id)
   UNION
   SELECT v.approval_source_id FROM revisions v JOIN keep k ON k.id=v.id WHERE v.approval_source_id IS NOT NULL
 )
 DELETE FROM dashboard_views v WHERE v.conversation_id=NEW.conversation_id AND NOT EXISTS(SELECT 1 FROM keep k WHERE k.id=v.id);
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER dashboard_retention AFTER INSERT OR UPDATE OF approved_at ON dashboard_views
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION prune_superseded_dashboard_views();

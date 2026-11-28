-- A public bookmark is independent of the current approved dashboard row.
ALTER TABLE dashboard_pins ADD COLUMN public_id uuid;
UPDATE dashboard_pins SET public_id=view_id;
ALTER TABLE dashboard_pins ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE dashboard_pins ADD UNIQUE(public_id);
CREATE FUNCTION set_dashboard_bookmark_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.public_id:=coalesce(NEW.public_id,NEW.view_id); RETURN NEW; END; $$;
CREATE TRIGGER dashboard_bookmark_id BEFORE INSERT ON dashboard_pins FOR EACH ROW EXECUTE FUNCTION set_dashboard_bookmark_id();

DROP TRIGGER dashboard_retention ON dashboard_views;
CREATE FUNCTION keep_current_dashboard(chat uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE latest uuid; published uuid;
BEGIN
 SELECT id INTO latest FROM dashboard_views WHERE conversation_id=chat ORDER BY created_at DESC,id DESC LIMIT 1;
 SELECT v.id INTO published FROM dashboard_views v JOIN analysis_runs r ON r.id=v.run_id WHERE v.conversation_id=chat AND v.approved_at IS NOT NULL AND r.status='succeeded' ORDER BY v.created_at DESC,v.id DESC LIMIT 1;
 IF latest IS NULL THEN RETURN; END IF;
 -- Existing bookmarks only. Never select a draft or change a bookmark's audience.
 IF published IS NOT NULL THEN
  UPDATE dashboard_pins pin SET view_id=published,current_view_id=published
   FROM dashboard_views v JOIN conversations c ON c.id=v.conversation_id
   WHERE v.id=pin.view_id AND v.conversation_id=chat AND c.owner_id=pin.owner_id AND (pin.view_id<>published OR pin.current_view_id IS DISTINCT FROM published);
 END IF;
 UPDATE dashboard_views SET approval_source_id=NULL WHERE conversation_id=chat AND approval_source_id IS NOT NULL;
 UPDATE conversation_messages m SET dashboard_view_id=coalesce(published,latest) FROM dashboard_views v
 WHERE v.conversation_id=chat AND v.id=m.dashboard_view_id AND v.id<>latest AND v.id IS DISTINCT FROM published;
 DELETE FROM dashboard_views v WHERE v.conversation_id=chat AND v.id<>latest AND v.id IS DISTINCT FROM published
 AND NOT EXISTS (SELECT FROM dashboard_pins p WHERE v.id IN (p.view_id,p.current_view_id))
 AND NOT EXISTS (SELECT FROM dashboard_views d WHERE d.approval_source_id=v.id);
END; $$;
SELECT keep_current_dashboard(conversation_id) FROM (SELECT DISTINCT conversation_id FROM dashboard_views) chats;
CREATE OR REPLACE FUNCTION prune_superseded_dashboard_views() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM keep_current_dashboard(NEW.conversation_id); RETURN NULL; END; $$;
CREATE CONSTRAINT TRIGGER dashboard_retention AFTER INSERT OR UPDATE OF approved_at ON dashboard_views DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION prune_superseded_dashboard_views();

-- The collector returns a complete manifest. Keep the most recent manifest with files,
-- with one editable/downloadable object per path. Future empty manifests clear the set.
DELETE FROM conversation_artifacts a USING (SELECT DISTINCT ON (conversation_id) conversation_id,agent_job_id FROM conversation_artifacts ORDER BY conversation_id,created_at DESC,id DESC) current_files
WHERE a.conversation_id=current_files.conversation_id AND a.agent_job_id<>current_files.agent_job_id;
CREATE UNIQUE INDEX conversation_current_artifact_path ON conversation_artifacts(conversation_id,path);

import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
const files=['analytics.sql','conversations.sql','harness.sql','attachments.sql','artifacts.sql','analyses.sql','dashboard-views.sql','dashboard-presentation.sql','dashboard-renderer.sql','auth.sql','analysis-run-messages.sql','dashboard-query-messages.sql','dashboard-pins.sql','dashboard-recalculations.sql','conversation-lifecycle.sql','knowledge.sql','knowledge-archive.sql','personal-sources.sql','conversation-title.sql','analysis-schedules.sql','dashboard-pin-revisions.sql','dashboard-retention.sql','daily-schedules.sql','conversation-handoffs.sql','backend-import.sql','current-workspace.sql','chat-file-previews.sql'];
const db=new pg.Client({connectionString:process.env.ANALYTICS_DATABASE_URL});await db.connect();
try{
 await db.query("SELECT pg_advisory_lock(hashtext('workspace-migrations'))");
 const {rows:[registry]}=await db.query("SELECT to_regclass('public.workspace_migrations') AS current,to_regclass('public.conversations') AS existing");
 if(!registry.current&&registry.existing)throw Error('Existing workspace: rename its migration ledger to workspace_migrations before upgrading. Do not replay migrations.');
 await db.query('CREATE TABLE IF NOT EXISTS workspace_migrations(name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
 for(const name of files){
  const source=await readFile(new URL('../provision/'+name,import.meta.url),'utf8'),sha=createHash('sha256').update(source).digest('hex');
  const previous=(await db.query('SELECT sha256 FROM workspace_migrations WHERE name=$1',[name])).rows[0];
  if(previous){
   if(previous.sha256!==sha)throw Error('Applied migration changed: '+name);
   continue;
  }
  await db.query('BEGIN');
  try{
   await db.query(source.replace(/^BEGIN;\s*/i,'').replace(/COMMIT;\s*$/i,''));
   await db.query('INSERT INTO workspace_migrations(name,sha256) VALUES($1,$2)',[name,sha]);await db.query('COMMIT');
  }
  catch(error){await db.query('ROLLBACK');throw error;}
  console.info('Applied migration:',name);
 }
}finally{await db.end();}

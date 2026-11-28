import {martLockKey,ownedMartNames,retireMarts} from './chat-marts';
import {api} from './workflow-builder';

// Only terminal runs explicitly enqueued by refreshRun. Never sweep by schema or table age.
export async function cleanupFailedMarts(db){
 const {rows}=await db.query("SELECT r.id,p.conversation_id AS chat,r.blueprint->>'workflowId' AS workflow,r.blueprint->'children' AS children FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.status='failed' AND r.execution_id IS NOT NULL AND r.blueprint->>'partialCleanupPending'='true'");
 for(const {id,chat,workflow,children} of rows){
  try{
   // Older paginated workflows may still have child executions after a parent cancellation.
   let active=false;
   for(const flow of [workflow,...(children||[]).map(c=>c.id)]){
    for(const status of ['running','waiting']){
     const page=await api('/executions?workflowId='+encodeURIComponent(flow)+'&status='+status+'&limit=1');
     if(!Array.isArray(page.data))throw Error('Unknown execution state');
     if(page.data.length){active=true;break;}
    }
    if(active)break;
   }
   if(active)continue;
   await db.query('BEGIN');await db.query("SET LOCAL lock_timeout='1s'");
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['conversation:'+chat]);
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[martLockKey(chat)]);
   const {rows:[run]}=await db.query("SELECT id,blueprint FROM analysis_runs WHERE id=$1 AND status='failed' AND approved_at IS NOT NULL AND execution_id IS NOT NULL AND blueprint->>'partialCleanupPending'='true' AND NOT (blueprint ? 'martPrefix') FOR UPDATE",[id]);
   if(run){
    const names=ownedMartNames(run,chat);
    const referenced=await db.query(`SELECT 1 WHERE EXISTS(SELECT 1 FROM analysis_publication WHERE run_id=$1) OR EXISTS(SELECT 1 FROM dashboard_views WHERE run_id=$1) OR EXISTS(SELECT 1 FROM analysis_runs other WHERE other.id<>$1 AND (other.blueprint->>'outputTable'=ANY($2::text[]) OR EXISTS(SELECT 1 FROM jsonb_each_text(other.blueprint->'tables') t WHERE t.value=ANY($2::text[]))))`,[id,names]);
    if(!referenced.rowCount){
     await retireMarts(db,run,chat);
     await db.query("UPDATE analysis_runs SET blueprint=blueprint-'partialCleanupPending' WHERE id=$1",[id]);
    }
   }
   await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');console.error('Partial mart cleanup deferred.',id,error.code||error.name);}
 }
}

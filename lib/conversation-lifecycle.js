import {analytics} from './analytics-store';
import {requireUser} from './auth';
import {requireOwnership} from './ownership';
import {agentAPI} from './harness';
import {ownedMartNames} from './chat-marts';
import {createHash} from 'node:crypto';

export async function archiveConversation(id,archived){
 await requireOwnership(await requireUser(),'conversations',id);
 const result=await analytics.query('UPDATE conversations SET archived_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1 AND deleted_at IS NULL AND deleting_at IS NULL RETURNING id',[id,archived]);
 if(!result.rowCount)throw Error('Conversation unavailable.');
 return {archived};
}
async function removeWorkflow(id){
 const url=(process.env.N8N_API_URL||'http://n8n:5678/api/v1')+'/workflows/'+encodeURIComponent(id);
 const headers={'X-N8N-API-KEY':process.env.N8N_API_KEY};
 const current=await fetch(url,{redirect:'manual',headers,cache:'no-store'});
 if(current.status===404)return;
 if(!current.ok)throw Error('Cannot inspect workflow '+id+' (n8n HTTP '+current.status+'). Retry deletion when n8n is available.');
 const workflow=await current.json();
 if(workflow.active||workflow.activeVersionId){
  const stopped=await fetch(url+'/unpublish',{method:'POST',redirect:'manual',headers});
  if(stopped.status===404)return;
  if(!stopped.ok)throw Error('Cannot unpublish workflow '+id+' (n8n HTTP '+stopped.status+'). Deletion is incomplete; retry deletion.');
 }
 if(!workflow.isArchived){
  const archived=await fetch(url+'/archive',{method:'POST',redirect:'manual',headers});
  if(archived.status===404)return;
  if(!archived.ok)throw Error('Cannot archive workflow '+id+' (n8n HTTP '+archived.status+'). Deletion is incomplete; retry deletion.');
 }
 const removed=await fetch(url,{method:'DELETE',redirect:'manual',headers});
 if(!removed.ok&&removed.status!==404)throw Error('Cannot delete workflow '+id+' (n8n HTTP '+removed.status+'). Deletion is incomplete; retry deletion.');
}
async function deletionPlan(db,id){
  const plans=(await db.query('SELECT id,workflow_id FROM plans WHERE conversation_id=$1',[id])).rows;
  const runs=(await db.query('SELECT r.* FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1',[id])).rows;
  const shared=(await db.query('SELECT DISTINCT v.run_id FROM dashboard_views v JOIN analysis_runs r ON r.id=v.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1 AND v.conversation_id<>$1',[id])).rows.map(row=>row.run_id);
  const removing=runs.filter(run=>!shared.includes(run.id));
  const workflows=[...new Set([...plans.map(plan=>plan.workflow_id),...removing.flatMap(run=>[run.blueprint?.workflowId,...(run.blueprint?.children||[]).map(child=>child.id)])].filter(Boolean))];
  const tables=[...new Set(removing.flatMap(run=>ownedMartNames(run,id)))];
  const present=(await db.query("SELECT relname FROM pg_class WHERE relnamespace=to_regnamespace('agent_marts') AND relkind='r' AND relname=ANY($1::text[])",[tables])).rows.map(row=>row.relname);
  const refs=(await db.query("SELECT 'dashboard:'||id AS ref FROM dashboard_views WHERE conversation_id=$1 UNION ALL SELECT 'file:'||id FROM conversation_artifacts WHERE conversation_id=$1 UNION ALL SELECT 'attachment:'||a.id FROM message_attachments a JOIN conversation_messages m ON m.id=a.message_id WHERE m.conversation_id=$1",[id])).rows.map(row=>row.ref);
  // Imported runs can refer to workflows that do not exist in this n8n instance.
  const live=[];
  if(workflows.length){let cursor;do{
   const url=new URL((process.env.N8N_API_URL||'http://n8n:5678/api/v1')+'/workflows');url.searchParams.set('limit','250');if(cursor)url.searchParams.set('cursor',cursor);
   const response=await fetch(url,{redirect:'manual',headers:{'X-N8N-API-KEY':process.env.N8N_API_KEY},cache:'no-store'});
   if(!response.ok)throw Error('Cannot count related workflows. No resources have been deleted.');
   const page=await response.json();live.push(...page.data.filter(w=>workflows.includes(w.id)).map(w=>w.id));cursor=page.nextCursor;
  }while(cursor);}
  const resources=[...refs,...present.map(t=>'mart:'+t),...live.map(w=>'workflow:'+w)].sort();
  return {removing,shared,workflows:live,count:resources.length,token:createHash('sha256').update(JSON.stringify([id,resources])).digest('hex')};
}
export async function previewDeletion(id){
 await requireOwnership(await requireUser(),'conversations',id);
 const {count,token}=await deletionPlan(analytics,id);return {count,token};
}
export async function deleteConversation(id,confirmation){
 const user=await requireUser();await requireOwnership(user,'conversations',id);
 const db=await analytics.connect();
 try{
  await db.query('SELECT pg_advisory_lock(hashtext($1))',['conversation:'+id]);
  const conversation=(await db.query('SELECT * FROM conversations WHERE id=$1',[id])).rows[0];
  if(conversation.owner_id!==user.id)throw Error('Conversation unavailable.');
  if(conversation.deleted_at)return {deleted:true};
  const active=(await db.query("SELECT EXISTS(SELECT 1 FROM harness_jobs WHERE conversation_id=$1 AND handled_at IS NULL) OR EXISTS(SELECT 1 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1 AND r.status IN ('preparing','starting','running')) AS active",[id])).rows[0].active;
  if(active)throw Error('Wait for the current activity to finish, or stop it, before deleting this chat.');
  const {removing,shared,workflows,token}=await deletionPlan(db,id);
  if(confirmation!==token)throw Error('The linked resources changed. Reopen the confirmation to review the new count.');
  for(const workflow of workflows)for(const status of ['running','waiting']){
   const response=await fetch((process.env.N8N_API_URL||'http://n8n:5678/api/v1')+'/executions?status='+status+'&workflowId='+encodeURIComponent(workflow),{redirect:'manual',headers:{'X-N8N-API-KEY':process.env.N8N_API_KEY},cache:'no-store'});
   if(!response.ok)throw Error('Cannot verify workflow activity (n8n HTTP '+response.status+'). Deletion has not completed; retry when n8n is available.');
   if((await response.json()).data?.length)throw Error('A related workflow is running. Wait for it to finish before deleting this chat.');
  }
  await db.query('UPDATE conversations SET deleting_at=COALESCE(deleting_at,now()) WHERE id=$1',[id]);
  for(const workflow of workflows)await removeWorkflow(workflow);
  for(const {runtime_id} of (await db.query('SELECT runtime_id FROM conversation_handoffs WHERE conversation_id=$1',[id])).rows)await agentAPI('/conversations/'+runtime_id+'/delete',{});
  await agentAPI('/conversations/'+id+'/delete',{});
  await db.query('BEGIN');
  await db.query('DELETE FROM message_attachments WHERE message_id IN (SELECT id FROM conversation_messages WHERE conversation_id=$1)',[id]);
  await db.query('DELETE FROM conversation_messages WHERE conversation_id=$1',[id]);
  await db.query('UPDATE conversation_messages SET dashboard_view_id=NULL WHERE dashboard_view_id IN (SELECT id FROM dashboard_views WHERE conversation_id=$1)',[id]);
  await db.query('UPDATE dashboard_views SET approval_source_id=NULL WHERE approval_source_id IN (SELECT id FROM dashboard_views WHERE conversation_id=$1)',[id]);
  await db.query('DELETE FROM dashboard_pins WHERE view_id IN (SELECT id FROM dashboard_views WHERE conversation_id=$1)',[id]);
  await db.query('DELETE FROM dashboard_views WHERE conversation_id=$1',[id]);
  await db.query('DELETE FROM conversation_artifacts WHERE conversation_id=$1',[id]);
  await db.query('DELETE FROM analysis_publication WHERE conversation_id=$1',[id]);
  for(const run of removing){
   for(const table of ownedMartNames(run,id)){
    await db.query('DROP TABLE IF EXISTS agent_marts."'+table+'"');
   }
   await db.query('UPDATE conversation_messages SET analysis_run_id=NULL WHERE analysis_run_id=$1',[run.id]);
   await db.query('DELETE FROM analysis_runs WHERE id=$1',[run.id]);
  }
  await db.query('DELETE FROM analysis_packages p WHERE conversation_id=$1 AND NOT EXISTS(SELECT 1 FROM analysis_runs r WHERE r.package_id=p.id)',[id]);
  await db.query('DELETE FROM dashboard_sources WHERE conversation_id=$1',[id]);
  await db.query('DELETE FROM publication WHERE plan_id IN (SELECT id FROM plans WHERE conversation_id=$1)',[id]);
  await db.query('DELETE FROM aggregates WHERE run_id IN (SELECT r.id FROM runs r JOIN plans p ON p.id=r.plan_id WHERE p.conversation_id=$1)',[id]);
  await db.query('DELETE FROM run_metrics WHERE run_id IN (SELECT r.id FROM runs r JOIN plans p ON p.id=r.plan_id WHERE p.conversation_id=$1)',[id]);
  await db.query('DELETE FROM runs WHERE plan_id IN (SELECT id FROM plans WHERE conversation_id=$1)',[id]);
  await db.query('UPDATE harness_jobs SET plan_id=NULL,result_plan_id=NULL WHERE conversation_id=$1',[id]);
  await db.query('DELETE FROM plans WHERE conversation_id=$1',[id]);
  await db.query('DELETE FROM harness_jobs j WHERE conversation_id=$1 AND NOT EXISTS(SELECT 1 FROM analysis_packages p WHERE p.agent_job_id=j.id)',[id]);
  await db.query("UPDATE conversations SET title='Deleted conversation',custom_title=NULL,deleted_at=now(),archived_at=now() WHERE id=$1",[id]);
  await db.query('COMMIT');
  return {deleted:true,retainedSharedRuns:shared.length};
 }catch(error){await db.query('ROLLBACK');throw error;}
 finally{await db.query('SELECT pg_advisory_unlock(hashtext($1))',['conversation:'+id]);db.release();}
}

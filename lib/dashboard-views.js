import {appPath} from './app-path';
import {randomUUID} from 'node:crypto';
import {digest,bindDashboardResult} from './dashboard-revisions';
import {analytics} from './analytics-store';
import {requireUser} from './auth';
import {ownsResource} from './ownership';
import {martLockKey} from './chat-marts';
import {nativeSQL} from './native-sql';
import {dashboardParameterNames} from './dashboard-parameters';
import {validateDashboard,validateViewSQL,compileViewSQL,viewParameters,validateViewData,presentationBasis} from './dashboard-contract';
export function dashboardDraft(artifacts=[]){
 const manifest=artifacts.find(a=>a.path==='dashboard.json');if(!manifest)return;
 const definition=validateDashboard(JSON.parse(manifest.content));
 const query=artifacts.find(a=>a.path===definition.sqlArtifact&&a.kind==='sql');if(!query)throw Error('Declare the dashboard SQL in artifacts.json.');
 const renderer=definition.rendererArtifact?artifacts.find(a=>a.path===definition.rendererArtifact&&a.kind==='renderer'):null;
 if(definition.rendererArtifact&&(!renderer||!renderer.content.trim()))throw Error('Declare the HTML renderer in artifacts.json as kind renderer.');
 return {definition,query,renderer};
}
export async function saveDashboardView(db,conversationId,jobId,draft){
 if(!draft)return;
 const {definition,query,renderer}=draft;
 await db.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[conversationId]);
 const original=(await db.query('SELECT p.definition FROM analysis_packages p JOIN conversations c ON c.id=p.conversation_id JOIN conversations target ON target.id=$2 AND target.owner_id=c.owner_id WHERE p.calculation_hash=$1 LIMIT 1',[definition.calculationHash,conversationId])).rows[0];
 if(!original)throw Error('Dashboard calculation fingerprint does not match a saved analysis package.');
 const tables=Object.fromEntries([...original.definition.extracts,...original.definition.stages].map(item=>[item.id,'validation_'+item.id]));
 await validateViewSQL(query.content,tables);
 const contentHash=digest(definition,query.content,renderer?.content);
 const previous=(await db.query('SELECT * FROM dashboard_views WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',[conversationId])).rows[0];
 if(previous?.content_hash===contentHash)return;
 const presentationOnly=Boolean(previous?.approved_at&&previous.run_id&&digest(previous.definition,previous.sql,previous.renderer_html)===previous.content_hash&&digest(presentationBasis(previous.definition),previous.sql)===digest(presentationBasis(definition),query.content));
 if(presentationOnly)await compatibleRun(db,previous,previous.run_id);
 if(previous&&(!previous.approved_at||presentationOnly)){
  await db.query('UPDATE dashboard_views SET agent_job_id=$2,definition=$3,sql=$4,content_hash=$5,renderer_html=$6,last_query_error=NULL WHERE id=$1',[previous.id,jobId,definition,query.content,contentHash,renderer?.content??null]);
 }else{
  // Keep the published interface readable until the changed data contract is approved.
  await db.query('INSERT INTO dashboard_views(id,conversation_id,agent_job_id,definition,sql,content_hash,renderer_html) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),conversationId,jobId,definition,query.content,contentHash,renderer?.content??null]);
 }
 await db.query('UPDATE conversations SET title=$2 WHERE id=$1',[conversationId,definition.title]);
}
export async function listDashboardViews(conversationId){return (await analytics.query("SELECT v.id,v.content_hash,v.agent_job_id,v.created_at,v.definition->>'title' AS title,v.approved_at,r.scheduled FROM dashboard_views v LEFT JOIN analysis_runs r ON r.id=v.run_id WHERE v.conversation_id=$1 ORDER BY v.created_at DESC,v.id DESC LIMIT 1",[conversationId])).rows;}
export async function dashboardViewContext(conversationId){
 return (await analytics.query(`SELECT v.id,v.last_query_error AS "queryError",v.definition->>'title' AS title,v.definition->>'calculationHash' AS "calculationHash",v.definition->>'rendererArtifact' AS "rendererArtifact",v.approved_at AS "approvedAt",v.approval_source_id AS "approvalSourceId",v.run_id AS "runId",r.snapshot,r.finished_at AS "publishedAt" FROM dashboard_views v LEFT JOIN analysis_runs r ON r.id=v.run_id WHERE v.conversation_id=$1 ORDER BY v.created_at DESC,v.id DESC LIMIT 1`,[conversationId])).rows[0]||null;
}
async function getView(db,id,lock=false,member=null){
 const scope=member?' AND approved_at IS NOT NULL AND run_id IS NOT NULL AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=dashboard_views.conversation_id AND c.owner_id=$2 AND c.deleted_at IS NULL AND c.deleting_at IS NULL)':'';
 const view=(await db.query('SELECT * FROM dashboard_views WHERE id=$1'+scope+(lock?' FOR UPDATE':''),member?[id,member]:[id])).rows[0];
 if(!view)throw Error('Dashboard view not found.');
 validateDashboard(view.definition);
 if(digest(view.definition,view.sql,view.renderer_html)!==view.content_hash)throw Error('Dashboard content changed after registration.');
 return view;
}
async function compatibleRun(db,view,runId,published=false){
 const run=(await db.query(`SELECT r.*,p.calculation_hash,p.conversation_id AS source_conversation_id,p.id AS calculation_revision,p.definition->>'title' AS title FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.id=$1 AND r.status='succeeded' AND r.approved_at IS NOT NULL AND p.calculation_hash=$2 AND EXISTS(SELECT 1 FROM conversations source JOIN conversations target ON target.owner_id=source.owner_id WHERE source.id=p.conversation_id AND target.id=$3) ${published?'AND EXISTS(SELECT 1 FROM analysis_publication pub WHERE pub.run_id=r.id)':''}`,[runId,view.definition.calculationHash,view.conversation_id])).rows[0];
 if(!run)throw Error('Select a complete published run with the same approved calculation.');
 return run;
}
async function availableRun(db,view,locked=false){
 // Follow publication only in the original result's conversation, never by hash across owners.
 const bound=await compatibleRun(db,view,view.run_id);
 if(locked)await db.query('SELECT pg_advisory_xact_lock_shared(hashtext($1))',[martLockKey(bound.source_conversation_id)]);
 const current=(await db.query('SELECT pub.run_id FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE pub.conversation_id=$1 AND p.calculation_hash=$2',[bound.source_conversation_id,view.definition.calculationHash])).rows[0];
 const run=await compatibleRun(db,view,current?.run_id||view.run_id);
 if(run.blueprint?.martsRetired)throw Error('This revision has no compatible result available. Open the latest approved dashboard.');
 return run;
}
const provenance=run=>({runId:run.id,snapshot:run.snapshot,publishedAt:run.finished_at,calculationRevision:run.calculation_revision,workflowId:run.blueprint.workflowId,sourceConversationId:run.source_conversation_id});
export async function dashboardOptimizationContext(conversationId,id){
 const entry=(await analytics.query('SELECT id FROM dashboard_views WHERE id::text=$1 AND conversation_id=$2 AND id=(SELECT id FROM dashboard_views WHERE conversation_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1)',[id,conversationId])).rows[0];
 if(!entry)throw Error('The selected dashboard does not belong to this conversation.');
 const view=await getView(analytics,entry.id);
 const run=view.run_id?await availableRun(analytics,view):null;
 const source=run
  ? await analytics.query('SELECT definition FROM analysis_packages WHERE id=$1',[run.calculation_revision])
  : await analytics.query('SELECT definition FROM analysis_packages WHERE conversation_id=$1 AND calculation_hash=$2 ORDER BY created_at DESC,id DESC LIMIT 1',[conversationId,view.definition.calculationHash]);
 return {viewId:view.id,dashboard:view.definition,sql:view.sql,renderer:view.renderer_html,calculation:source.rows[0]?.definition||null,provenance:run?provenance(run):null};
}
export async function dashboardViewDetails(id){
 const view=await getView(analytics,id);
 const canEdit=await ownsResource(await requireUser(),'dashboard-views',id);
 const pinId=(await analytics.query('SELECT public_id FROM dashboard_pins WHERE COALESCE(current_view_id,view_id)=$1',[id])).rows[0]?.public_id||null;
 const candidates=canEdit?(await analytics.query("SELECT r.id,r.snapshot,r.finished_at,p.conversation_id,p.definition->>'title' AS title FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE r.status='succeeded' AND r.approved_at IS NOT NULL AND p.calculation_hash=$1 AND p.conversation_id=$2 ORDER BY r.finished_at DESC,r.id LIMIT 1",[view.definition.calculationHash,view.conversation_id])).rows:[];
 const run=view.run_id?await availableRun(analytics,view):null;
 return {id:view.id,canEdit,pinned:Boolean(pinId),pinId,definition:view.definition,sql:canEdit?view.sql:'',hash:view.content_hash,approvedAt:view.approved_at,approvalSourceId:view.approval_source_id,renderer:view.renderer_html!==null?{path:view.definition.rendererArtifact,url:appPath('/api/dashboard-views/')+view.id+'/renderer'}:null,candidates,provenance:run?provenance(run):null};
}
export async function observedDashboard(member,id,renderer=false){
 const db=await analytics.connect();try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const view=await getView(db,id,false,member),run=await availableRun(db,view);
  const result=renderer?view.renderer_html:{id,canEdit:false,candidates:[],definition:view.definition,approvedAt:view.approved_at,hash:view.content_hash,sql:'',provenance:provenance(run),renderer:view.renderer_html?{url:appPath('/api/view-as/')+member+'/'+id+'?renderer=1'}:null};
  await db.query('COMMIT');return result;
 }catch(err){await db.query('ROLLBACK');throw err;}finally{db.release();}
}
export async function dashboardRenderer(id){
 const view=await getView(analytics,id);if(view.renderer_html===null)throw Error('This revision has no iframe renderer.');
 return view.renderer_html;
}
export async function approveDashboardView(id,{hash,runId}){
 const db=await analytics.connect();
 try{
  await db.query('BEGIN');const view=await getView(db,id,true);
  if(hash!==view.content_hash)throw Error('Review the current dashboard revision before approving.');
  if(view.run_id&&view.run_id!==runId)throw Error('This revision is pinned to its approved run. Create a new revision to change it.');
  const latest=(await db.query(`SELECT pub.run_id FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE pub.conversation_id=$1 AND p.conversation_id=$1 AND p.calculation_hash=$2 AND r.status='succeeded' FOR SHARE OF pub`,[view.conversation_id,view.definition.calculationHash])).rows[0];
  if(!latest||runId&&runId!==latest.run_id)throw Error('The latest compatible published result has changed. Refresh the dashboard before approving.');
  const run=await compatibleRun(db,view,latest.run_id,true);await validateViewSQL(view.sql,run.blueprint.tables);
  await db.query('UPDATE dashboard_views SET run_id=$2,approved_at=COALESCE(approved_at,now()) WHERE id=$1',[id,run.id]);
  await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
 return dashboardViewDetails(id);
}
export async function updateDashboardResult(id,{hash,runId}){
 const db=await analytics.connect();let nextId;
 try{
  await db.query('BEGIN');const view=await getView(db,id,true);
  if(!view.approved_at||hash!==view.content_hash)throw Error('Review the current approved dashboard before updating its result.');
  const run=await compatibleRun(db,view,runId,true);
  if(run.id===view.run_id)throw Error('This dashboard already uses the selected result.');
  nextId=await bindDashboardResult(db,view,run);
  await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
 return dashboardViewDetails(nextId);
}
export async function queryDashboardView(id,input,member=null){
 const db=await analytics.connect();
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL TIME ZONE 'UTC'");await db.query("SET LOCAL lc_time='C'");
  const view=await getView(db,id,false,member);
  if(!view.approved_at||!view.run_id)throw Error('Review and approve this view before querying published results.');
  const run=await availableRun(db,view,true);
  const {sql,bindings,isolated,relations}=await compileViewSQL(view.sql,run.blueprint.tables);
  const parameters=viewParameters(input,view.definition,bindings);
  await db.query('SET LOCAL search_path=pg_catalog');
  const values=bindings.map(name=>parameters[dashboardParameterNames.indexOf(name)]);
  const result=isolated?await nativeSQL(db,{sql,values,inputs:relations.map(name=>({schema:'agent_marts',name}))}):await db.query(sql,values);
  if(result.rows.length!==1)throw Error('The view must return exactly one data object.');
  const data=validateViewData(result.rows[0].data,parameters,view.definition,bindings);
  await db.query('COMMIT');
  return {data,provenance:{...provenance(run),viewRevision:view.id,queriedAt:new Date().toISOString(),verification:'Interactive comparison not yet certified.'}};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

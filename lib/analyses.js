import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {analytics,sourceContext,preflightAnalysis} from './analytics-store';
import {validateAnalysis,quote} from './analysis-contract';
import {compileAnalysisRun} from './analysis-workflow';
import {api} from './workflow-builder';
import {requireStableSource} from './source-refresh';
import {martLockKey,promoteMarts,retireMarts} from './chat-marts';
import {publishScheduledDashboard} from './dashboard-revisions';
import {executionFailure,recordRunMessage} from './analysis-run-messages';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function requireSourceFit(definition,context){
 const result=await preflightAnalysis(definition,context);
 if(!result.ok)throw Error('Preflight failed: '+result.check+'. The calculation does not match the source data. Correct its field/value mapping using context.json before requesting approval. No workflow was started.');
}
export async function saveAnalysisPackage(db,conversationId,jobId,pack,interactiveCalculationHash){
 if(!pack)return;
 await validateAnalysis(pack.definition);
 const calculationHash=hash(Object.fromEntries(['version','extracts','stages','checks','dataSql'].map(key=>[key,pack.definition[key]])));
 if(pack.renderer===null&&interactiveCalculationHash!==calculationHash)throw Error('Provide a matching interactive dashboard or a legacy report.mjs for this calculation.');
 if(pack.renderer!==null&&(typeof pack.renderer!=='string'||!pack.renderer.trim()))throw Error('Invalid legacy report.mjs.');
 const contentHash=hash(pack),previous=(await db.query('SELECT content_hash,calculation_hash FROM analysis_packages WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[conversationId])).rows[0];
 if(previous?.content_hash===contentHash)return;
 if(previous?.calculation_hash!==calculationHash)await requireSourceFit(pack.definition,await sourceContext());
 await db.query('INSERT INTO analysis_packages(id,conversation_id,agent_job_id,definition,renderer,content_hash,calculation_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),conversationId,jobId,pack.definition,pack.renderer??'',contentHash,calculationHash]);
 await db.query('UPDATE conversations SET title=$2 WHERE id=$1',[conversationId,pack.definition.title]);
}
export async function listAnalyses(conversationId){return (await analytics.query('SELECT id,agent_job_id,created_at,definition->>\'title\' AS title FROM analysis_packages WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[conversationId])).rows;}
export async function getPackage(id){const row=(await analytics.query('SELECT * FROM analysis_packages WHERE id=$1',[id])).rows[0];if(!row)throw Error('Analysis not found.');return row;}
async function assertBlueprint(blueprint){
 for(const item of [{id:blueprint.workflowId,workflow:blueprint.workflow},...blueprint.children]){
  const current=await api('/workflows/'+encodeURIComponent(item.id));
  if(!isDeepStrictEqual(current.nodes,item.workflow.nodes)||!isDeepStrictEqual(current.connections,item.workflow.connections)||Object.entries(item.workflow.settings).some(([key,value])=>!isDeepStrictEqual(current.settings?.[key],value)))throw Error('The n8n workflow changed after compilation. Create a fresh review run.');
 }
}
async function deactivateBlueprint(blueprint){
 for(const id of [blueprint.workflowId,...blueprint.children.map(child=>child.id)]){
  const workflow=await api('/workflows/'+encodeURIComponent(id));
  if(workflow.active)await api('/workflows/'+encodeURIComponent(id)+'/deactivate','POST',{});
 }
}
export async function reviewAnalysis(packageId,{scheduled=false}={}){
 const pack=await getPackage(packageId),context=await sourceContext(),id=randomUUID();
 await analytics.query("INSERT INTO analysis_runs(id,package_id,status,snapshot,scheduled) VALUES($1,$2,'preparing',$3,$4)",[id,packageId,context.snapshot,scheduled]);
 try{if(scheduled)await requireStableSource();await requireSourceFit(pack.definition,context);const blueprint=await compileAnalysisRun(pack.definition,context,id);await analytics.query("UPDATE analysis_runs SET blueprint=$2,status='review' WHERE id=$1",[id,blueprint]);return {runId:id};}
 catch(error){await analytics.query("UPDATE analysis_runs SET status='failed',error=$2,finished_at=now() WHERE id=$1",[id,error.message]);throw error;}
}
export async function runAnalysis(packageId,runId){
 const db=await analytics.connect();let run;
 try{await db.query('BEGIN');run=(await db.query('SELECT * FROM analysis_runs WHERE id=$1 AND package_id=$2 FOR UPDATE',[runId,packageId])).rows[0];if(!run||run.status!=='review')throw Error('Review a fresh run before approving execution.');
  if(!run.scheduled&&(await db.query("SELECT 1 FROM analysis_runs active JOIN analysis_packages p ON p.id=active.package_id JOIN analysis_packages target ON target.conversation_id=p.conversation_id WHERE target.id=$1 AND active.scheduled AND active.status IN ('preparing','review','starting','running') LIMIT 1",[packageId])).rowCount)throw Error('Wait for the scheduled calculation to finish.');
  if(run.scheduled)await requireStableSource();
  await assertBlueprint(run.blueprint);
  const current=await sourceContext();if(!isDeepStrictEqual(current.snapshot,run.snapshot))throw Error('Source snapshot changed since review.');
  await requireSourceFit((await getPackage(packageId)).definition,current);
  await db.query("UPDATE analysis_runs SET status='starting',approved_at=now() WHERE id=$1",[runId]);await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
 try{
  for(const child of run.blueprint.children)await api('/workflows/'+encodeURIComponent(child.id)+'/activate','POST',{});
  await api('/workflows/'+encodeURIComponent(run.blueprint.workflowId)+'/activate','POST',{});
  await recordRunMessage(runId);
  return {runId,status:'starting'};
 }catch(error){
  const cleanup=await Promise.allSettled([deactivateBlueprint(run.blueprint)]);
  const message=error.message+(cleanup[0].status==='rejected'?' · Workflow deactivation needs attention: '+cleanup[0].reason.message:'');
  await analytics.query("UPDATE analysis_runs SET status='failed',error=$2,finished_at=now() WHERE id=$1",[runId,message]);throw new Error(message);
 }
}
export async function stopAnalysis(packageId,runId){
 const run=(await analytics.query("SELECT blueprint->>'workflowId' AS workflow FROM analysis_runs WHERE id=$1 AND package_id=$2 AND approved_at IS NOT NULL AND status='running'",[runId,packageId])).rows[0];
 if(!run?.workflow)throw Error('This calculation is not running. Refresh its status.');
 const {data}=await api('/executions?workflowId='+encodeURIComponent(run.workflow)+'&limit=1');
 const execution=data?.[0];
 if(!execution||execution.workflowId!==run.workflow||!/^\d+$/.test(String(execution.id)))throw Error('Execution not registered yet. Try again shortly.');
 if(['success','error','canceled','crashed'].includes(execution.status))return {alreadyFinished:true};
 await api('/executions/'+encodeURIComponent(execution.id)+'/stop','POST');return {requested:true};
}
export async function refreshRun(run){
 if(!run?.approved_at)return;
 if(run?.status==='starting'){
  const db=await analytics.connect();
  try{
   await db.query('BEGIN');const current=(await db.query('SELECT status FROM analysis_runs WHERE id=$1 FOR UPDATE',[run.id])).rows[0];
   if(current.status==='starting'){
    let response;
    try{response=await fetch((process.env.N8N_INTERNAL_URL||'http://n8n:5678')+'/webhook/analysis-'+run.id,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','x-demo-key':process.env.DEMO_SHARED_KEY},body:'{}'});}
    catch(error){
     // A queued n8n execution may already exist when the webhook response times out.
     // Each immutable review has its own workflow; never resend this POST on an ambiguous response.
     await db.query("UPDATE analysis_runs SET status='running',blueprint=jsonb_set(blueprint,'{dispatchUnconfirmed}','true') WHERE id=$1",[run.id]);
     await db.query('COMMIT');return;
    }
    if(response.status===404){await db.query('ROLLBACK');return;}
    if(!response.ok)throw Error('n8n did not accept the approved run: HTTP '+response.status);
    await db.query("UPDATE analysis_runs SET status='running' WHERE id=$1",[run.id]);
   }
   await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');await analytics.query("UPDATE analysis_runs SET status='failed',error=$2,finished_at=now() WHERE id=$1 AND status='starting'",[run.id,error.message]);throw error;}
  finally{db.release();}
  return;
 }
 if(!run||run.status!=='running')return;
 const executions=await api('/executions?workflowId='+encodeURIComponent(run.blueprint.workflowId)+'&limit=1');const execution=executions.data?.[0];
 if(run.blueprint.dispatchUnconfirmed&&Array.isArray(executions.data)){
  if(!execution){await deactivateBlueprint(run.blueprint);await analytics.query("UPDATE analysis_runs SET status='failed',error='Webhook response lost; n8n has no execution for this reviewed workflow.',finished_at=now(),blueprint=jsonb_set(blueprint,'{partialCleanupPending}','true') WHERE id=$1 AND status='running'",[run.id]);return;}
  await analytics.query("UPDATE analysis_runs SET execution_id=$2,blueprint=blueprint-'dispatchUnconfirmed' WHERE id=$1 AND status='running'",[run.id,String(execution.id)]);
 }
 if(!execution||!execution.finished&&!['success','error','canceled','crashed'].includes(execution.status))return;
 await deactivateBlueprint(run.blueprint);
 if(execution.status!=='success'){
  await analytics.query("UPDATE analysis_runs SET status='failed',execution_id=$2,error=$3,finished_at=now(),blueprint=jsonb_set(blueprint,'{partialCleanupPending}','true') WHERE id=$1 AND status='running'",[run.id,String(execution.id),await executionFailure(run,execution)]);return;
 }
 try{
  await assertBlueprint(run.blueprint);
  const context=await sourceContext();if(!isDeepStrictEqual(context.snapshot,run.snapshot))throw Error('Snapshot changed before publication.');
  const result=await analytics.query('SELECT data FROM agent_marts.'+quote(run.blueprint.outputTable));
  if(result.rows.length!==1||!result.rows[0].data||typeof result.rows[0].data!=='object'||Array.isArray(result.rows[0].data))throw Error('dataSql must return one JSON object in a data column.');
  function requireDecimalStrings(value){if(typeof value==='number')throw Error('Dashboard JSON must encode numbers as decimal strings, not JSON numeric values.');if(value&&typeof value==='object')for(const nested of Object.values(value))requireDecimalStrings(nested);}
  requireDecimalStrings(result.rows[0].data);
  const db=await analytics.connect();
  try{await db.query('BEGIN');const saved=(await db.query("UPDATE analysis_runs SET status='succeeded',execution_id=$2,data=$3,finished_at=now() WHERE id=$1 AND status='running' RETURNING package_id",[run.id,String(execution.id),result.rows[0].data])).rows[0];
   if(saved){
    const chat=(await db.query('SELECT c.id,c.title,c.custom_title FROM conversations c JOIN analysis_packages p ON p.conversation_id=c.id WHERE p.id=$1',[saved.package_id])).rows[0];
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[martLockKey(chat.id)]);
    const prior=(await db.query('SELECT r.id,r.blueprint FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id WHERE pub.conversation_id=$1',[chat.id])).rows[0];
    const published=await db.query(`INSERT INTO analysis_publication(conversation_id,run_id) SELECT conversation_id,$1 FROM analysis_packages WHERE id=$2 ON CONFLICT(conversation_id) DO UPDATE SET run_id=EXCLUDED.run_id WHERE (SELECT (created_at,id) FROM analysis_runs WHERE id=EXCLUDED.run_id)>(SELECT (created_at,id) FROM analysis_runs WHERE id=analysis_publication.run_id)`,[run.id,saved.package_id]);
    if(published.rowCount){
     const pack=(await db.query('SELECT conversation_id,calculation_hash FROM analysis_packages WHERE id=$1',[saved.package_id])).rows[0];
     const promoted=await promoteMarts(db,run,chat,prior);
     await publishScheduledDashboard(db,promoted,pack);
    }else await retireMarts(db,run,chat.id);
   }
   await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
 }catch(error){await analytics.query("UPDATE analysis_runs SET status='failed',execution_id=$3,error=$2,finished_at=now(),blueprint=jsonb_set(blueprint,'{partialCleanupPending}','true') WHERE id=$1 AND status='running'",[run.id,error.message,String(execution.id)]);}
}
export async function analysisContext(conversationId){
 const current=(await analytics.query('SELECT r.id FROM analysis_packages p JOIN LATERAL (SELECT id FROM analysis_runs WHERE package_id=p.id ORDER BY created_at DESC,id DESC LIMIT 1) r ON true WHERE p.conversation_id=$1 ORDER BY p.created_at DESC,p.id DESC LIMIT 1',[conversationId])).rows[0];
 if(current)await recordRunMessage(current.id);
 const latest=(await analytics.query("SELECT p.id AS package_id,p.calculation_hash AS \"calculationHash\",p.definition->>'title' AS title,r.id AS run_id,r.status,r.error,r.execution_id,r.approved_at,r.finished_at FROM analysis_packages p LEFT JOIN LATERAL (SELECT * FROM analysis_runs WHERE package_id=p.id ORDER BY created_at DESC,id DESC LIMIT 1) r ON true WHERE p.conversation_id=$1 ORDER BY p.created_at DESC,p.id DESC LIMIT 1",[conversationId])).rows[0];
 if(latest&&!latest.run_id){
  const reused=(await analytics.query("SELECT r.id AS run_id,r.status,r.error,r.finished_at FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages original ON original.id=r.package_id JOIN analysis_packages current_package ON current_package.id=$2 AND current_package.calculation_hash=original.calculation_hash WHERE pub.conversation_id=$1",[conversationId,latest.package_id])).rows[0];
  if(reused)return {...latest,...reused,reused_calculation:true};
 }
 return latest?{...latest,scheduling:{supported:true,managedBy:'The conversation owner in the Scheduling tab',sourceRefreshSeparate:true},executionControl:'The first run requires explicit approval. The owner can schedule an already approved calculation. An HTML preview is not a calculated result.'}:null;
}
export async function analysisDetails(id){
 const pack=await getPackage(id);let runs=(await analytics.query('SELECT * FROM analysis_runs WHERE package_id=$1 ORDER BY created_at DESC,id DESC',[id])).rows;
 await analysisContext(pack.conversation_id);
 runs=(await analytics.query('SELECT * FROM analysis_runs WHERE package_id=$1 ORDER BY created_at DESC,id DESC',[id])).rows;
 const published=(await analytics.query('SELECT r.*,p.calculation_hash,p.renderer,p.definition FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE pub.conversation_id=$1',[pack.conversation_id])).rows[0];
 const compatible=published?.calculation_hash===pack.calculation_hash;
 const source=published&&!compatible?published.renderer:pack.renderer;
 let html=null;
 if(source){
  const data=published?{...published.data,snapshot:published.snapshot,execution:{...published.data.execution,engine:'n8n',workflowId:published.blueprint.workflowId,runId:published.id}}:{snapshot:(await sourceContext()).snapshot};
  const response=await fetch((process.env.AGENT_URL||'http://agent:8080')+'/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({conversation_id:pack.conversation_id,source,data,export_name:'renderDashboard',isolated:true})});
  const rendered=await response.json();if(!response.ok)throw Error(rendered.detail||'Dashboard rendering failed.');
  html=rendered.html.replace(/^<!doctype html>/i,'<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">');
 }
 const active=(await analytics.query(`SELECT r.id,r.package_id,r.status,p.definition->'extracts' AS extracts,p.definition->'stages' AS stages,
   ARRAY(SELECT t.key FROM jsonb_each_text(r.blueprint->'tables') t JOIN pg_catalog.pg_class c ON c.relname=t.value AND c.relnamespace='agent_marts'::regnamespace) AS started
   FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1 AND r.status IN ('starting','running') ORDER BY r.approved_at DESC LIMIT 1`,[pack.conversation_id])).rows[0];
 let progress=null;
 if(active){
  const {extracts,stages,started}=active,stage=stages.findIndex(s=>!started.includes(s.id));
  // A source table exists before its pages finish; only the next extraction proves the previous one is done.
  const last=extracts.findLastIndex(s=>started.includes(s.id)),built=stages.filter(s=>started.includes(s.id)).length;
  const completed=built?extracts.length+built:Math.max(last,0);
  const phase=active.status==='starting'?'Starting workflow':built?(stage<0?'Checking and publishing results':'Building '+stages[stage].id):last>=0?'Extracting '+extracts[last].id:'Reading source snapshot';
  progress={completed,total:extracts.length+stages.length+1,phase};
 }
 const running=Boolean(active);
 const latest=(await analytics.query('SELECT id FROM analysis_packages WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[pack.conversation_id])).rows[0];
 const preparationPending=latest?.id===pack.id&&((!runs.length&&!compatible)||runs[0]?.status==='preparing');
 return {progress,stoppableRun:active?.status==='running'?{id:active.id,packageId:active.package_id}:null,pending:running,preparationPending,package:{id:pack.id,title:pack.definition.title,explanation:pack.definition.explanation,definition:pack.definition,hash:pack.content_hash},runs:runs.map(({data,...run})=>run),dashboard:{html,state:published?compatible?'calculated':'previous_result':'preview',runId:published?.id||null,workflowId:published?.blueprint.workflowId||null,publishedAt:published?.finished_at||null}};
}

import {readFile} from 'node:fs/promises';
import {quickTicket} from './quick-answer';
import {requireUser} from './auth';
import {knowledgeForConversation} from './knowledge';
import {sourcesForConversation,sourcePartForConversation,sourcePartSize} from './personal-sources';
import {Readable} from 'node:stream';
import {saveArtifacts} from './artifacts';
import {dashboardDraft,saveDashboardView,dashboardViewContext} from './dashboard-views';
import {saveAnalysisPackage,analysisContext} from './analyses';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {analytics,sourceContext,getPublishedData,validatePlan} from './analytics-store';
import {contract} from './generation-contract';
import {nativeWorkflow} from './native-workflow';
import {workflowForReview,createReviewDraft} from './workflow-builder';

export async function agentAPI(path,body){
 const response=await fetch((process.env.AGENT_URL||'http://agent:8080')+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 const data=await response.json();if(!response.ok)throw new Error(data.detail||'Agent service failed.');return data;
}
async function queueAgent(request,sources,chat){
 if(!sources.length)return agentAPI('/jobs',request);
 async function* payload(){
  yield JSON.stringify({...request,sources})+'\n';
  for(const {id,size} of sources)for(let offset=0;offset<size;offset+=sourcePartSize){
   yield (await sourcePartForConversation(chat,id,offset)).toString('base64')+'\n';
  }
 }
 const response=await fetch((process.env.AGENT_URL||'http://agent:8080')+'/jobs',{method:'POST',headers:{'Content-Type':'application/x-ndjson'},body:Readable.toWeb(Readable.from(payload(),{objectMode:false}),{strategy:{highWaterMark:1,size:chunk=>chunk.byteLength}}),duplex:'half',cache:'no-store'});
 const data=await response.json();if(!response.ok)throw Error(data.detail||'Agent service failed.');return data;
}
const operational=d=>Object.fromEntries(['metrics','windowDays','granularity','schedule','scheduleHour','contractVersion'].map(key=>[key,d[key]]));
export async function startAgent({conversationId,model,prompt,history,currentPlan,optimization,attachments=[],modelInput,effort,effortLevels}){
 const [knowledge,sources]=await Promise.all([knowledgeForConversation(conversationId),sourcesForConversation(conversationId)]);
 const projectFile=process.env.WORKSPACE_PROJECT_CONTEXT_FILE;
 const actor=await requireUser(),context=await sourceContext();
 const files={
  'knowledge.json':JSON.stringify(knowledge,null,2),
  'knowledge.mjs':await readFile(process.cwd()+'/harness/knowledge.mjs','utf8'),
  'AGENTS.md':await readFile(process.cwd()+'/harness/AGENTS.md','utf8'),
  'ANALYSIS-CONTRACT.md':await readFile(process.cwd()+'/harness/ANALYSIS-CONTRACT.md','utf8'),
  'PROJECT.md':currentPlan&&projectFile?await readFile(projectFile,'utf8'):'Use the current request, schema and conversation owner’s Knowledge for business definitions.',
  'context.json':JSON.stringify({...context,...(currentPlan?{contract}:{}),knowledgeIndex:knowledge.map(({id,title,updated_at})=>({id,title,updatedAt:updated_at})),analysis:await analysisContext(conversationId),dashboardView:await dashboardViewContext(conversationId),...(optimization?{optimizationTarget:optimization}:{}),selectedPlanId:currentPlan?.id||null,workflowPublished:Boolean(currentPlan?.published_at)},null,2),
 };
 if(currentPlan){
  const definition=currentPlan.definition,override=(await analytics.query('SELECT * FROM dashboard_sources WHERE plan_id=$1',[currentPlan.id])).rows[0];
  const data=await getPublishedData(currentPlan.id),workflow=await workflowForReview(currentPlan);
  Object.assign(files,{
   'plan.json':JSON.stringify({...definition,...override?.presentation},null,2),
   'workflow.json':JSON.stringify({name:workflow.name,nodes:workflow.nodes,connections:workflow.connections,settings:{executionOrder:'v1',...workflow.settings}},null,2),
   'renderer.mjs':override?.source||await readFile(process.cwd()+'/lib/generation-dashboard.js','utf8'),
  'results.json':JSON.stringify(data?{...data,contract,definition:{...data.definition,...override?.presentation}}:null,null,2),
  'render.mjs':"import {readFile,writeFile} from 'node:fs/promises';\nimport {renderGenerationDashboard} from './renderer.mjs';\nconst data=JSON.parse(await readFile('results.json','utf8'));\nif(!data)throw new Error('No published aggregates. Do not invent results.');\nawait writeFile('dashboard.html',renderGenerationDashboard(data));\nconsole.log('Rendered published aggregates into dashboard.html');\n"
  });
 }
 const handoff=(await analytics.query('SELECT runtime_id FROM conversation_handoffs WHERE conversation_id=$1 ORDER BY transferred_at DESC LIMIT 1',[conversationId])).rows[0];
 if(handoff){
  const view=(await analytics.query('SELECT definition,sql,renderer_html FROM dashboard_views WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[conversationId])).rows[0];
  const pack=(await analytics.query('SELECT definition,renderer FROM analysis_packages WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[conversationId])).rows[0];
  const artifacts=[];
  function seed(path,content,kind){if(typeof path==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(path)&&content!=null&&!Object.hasOwn(files,path)){files[path]=content;artifacts.push({kind,path,title:path});}}
  if(pack){seed('analysis.json',JSON.stringify(pack.definition),'analysis');if(pack.renderer)seed('report.mjs',pack.renderer,'renderer');}
  if(view){seed('dashboard.json',JSON.stringify(view.definition),'dashboard');seed(view.definition.sqlArtifact,view.sql,'sql');seed(view.definition.rendererArtifact,view.renderer_html,'renderer');}
  if(artifacts.length)files['artifacts.json']=JSON.stringify({artifacts});
 }
 const job=await queueAgent({conversation_id:handoff?.runtime_id||conversationId,quickTicket:context.snapshot?quickTicket(conversationId,actor.id,context.snapshot.sha256):null,model,prompt,optimization_view_id:optimization?.viewId||null,plan_id:currentPlan?.id||null,files,history,attachments,model_input:modelInput,effort,effort_levels:effortLevels},sources,conversationId);
 await analytics.query('INSERT INTO harness_jobs(id,conversation_id,plan_id) VALUES($1,$2,$3)',[job.id,conversationId,currentPlan?.id||null]);
 return job;
}
export async function finishAgent(id){
 const job=await agentAPI('/jobs/'+id);
 const storedChat=(await analytics.query('SELECT conversation_id FROM harness_jobs WHERE id=$1',[id])).rows[0];if(!storedChat)throw Error('Unknown agent job.');job.conversationId=storedChat.conversation_id;
 if(['queued','running'].includes(job.status))return job;
 const db=await analytics.connect();let newPlanId;
 try{
  await db.query('BEGIN');const stored=(await db.query('SELECT * FROM harness_jobs WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!stored)throw new Error('Unknown agent job.');
  if(stored.handled_at){await db.query('COMMIT');return {...job,status:stored.error?'error':job.status,planId:stored.result_plan_id||stored.plan_id,error:stored.error||job.error};}
  let planId=stored.plan_id;
  if(job.status==='complete'&&!job.quickAnswer&&stored.plan_id){
   const definition=JSON.parse(job.artifacts['plan.json']);definition.model=job.model;validatePlan(definition);
   const baseline=JSON.parse(job.baseline['plan.json']);
   const workflowChanged=!isDeepStrictEqual(JSON.parse(job.artifacts['workflow.json']),JSON.parse(job.baseline['workflow.json']));
   const analysisChanged=JSON.stringify(operational(definition))!==JSON.stringify(operational(baseline));
   const rendererChanged=job.artifacts['renderer.mjs']!==job.baseline['renderer.mjs'];
   const presentationChanged=['title','explanation','sections'].some(key=>JSON.stringify(definition[key])!==JSON.stringify(baseline[key]));
   if(analysisChanged||workflowChanged||(!planId&&(job.artifacts['plan.json']!==job.baseline['plan.json']))){
    newPlanId=randomUUID();planId=newPlanId;
    let workflow=JSON.parse(job.artifacts['workflow.json']);
    const period=workflow.nodes.find(node=>node.name==='Resolve snapshot period');
    if(!period)throw new Error('The workflow is missing its snapshot/approval context.');
    const oldId=JSON.parse(period.parameters.jsCode.split('\n')[0].slice('const planId='.length,-1));
    workflow=JSON.parse(JSON.stringify(workflow).replaceAll(oldId,newPlanId));
    const resolve=workflow.nodes.find(node=>node.name==='Resolve snapshot period');
    const lines=resolve.parameters.jsCode.split('\n');lines[1]='const definition='+JSON.stringify(operational(definition))+';';resolve.parameters.jsCode=lines.join('\n');
    workflow.name='Analytics Builder · '+definition.title;
    for(const node of workflow.nodes)if(node.type==='n8n-nodes-base.webhook')node.webhookId=randomUUID();
    const expected=await nativeWorkflow({id:newPlanId,definition});
    if(workflow.nodes.length!==expected.nodes.length||!isDeepStrictEqual(workflow.connections,expected.connections))throw new Error('The analysis must retain its snapshot, validation and atomic-publication path.');
    for(const node of expected.nodes){
     const candidate=workflow.nodes.find(item=>item.name===node.name);
     if(!candidate||candidate.type!==node.type||!isDeepStrictEqual(candidate.credentials,node.credentials))throw new Error('Analysis node or credential changed: '+node.name);
     if(!node.name.startsWith('Aggregate ')&&!isDeepStrictEqual(candidate.parameters,node.parameters))throw new Error('Required analysis control changed: '+node.name);
    }
    await db.query('INSERT INTO plans(id,prompt,definition,conversation_id,workflow_template) VALUES($1,$2,$3,$4,$5)',[newPlanId,job.prompt,definition,stored.conversation_id,workflow]);
    await db.query('UPDATE conversations SET title=$2 WHERE id=$1',[stored.conversation_id,definition.title]);
   }
   if(planId&&(rendererChanged||presentationChanged||newPlanId)){
    const source=job.artifacts['renderer.mjs'];
    const presentation=Object.fromEntries(['title','sections','explanation'].map(key=>[key,definition[key]]));
    const data=stored.plan_id?await getPublishedData(stored.plan_id):null;
    if(data)await agentAPI('/render',{conversation_id:stored.conversation_id,source,data:{...data,contract,definition:{...data.definition,...presentation}}});
    await db.query('INSERT INTO dashboard_sources(plan_id,conversation_id,source,presentation) VALUES($1,$2,$3,$4) ON CONFLICT(plan_id) DO UPDATE SET source=EXCLUDED.source,presentation=EXCLUDED.presentation,conversation_id=EXCLUDED.conversation_id',[planId,stored.conversation_id,source,presentation]);
   }
  }
  if(job.status==='complete'&&!job.quickAnswer){
   const draft=dashboardDraft(job.generatedArtifacts);
   if(job.optimizationViewId){
    const original=(await db.query('SELECT definition,renderer_html FROM dashboard_views WHERE id=$1 AND conversation_id=$2',[job.optimizationViewId,stored.conversation_id])).rows[0];
    const presentation=definition=>{const {calculationHash,sqlArtifact,...rest}=definition;return rest;};
    if(!original||!draft||!isDeepStrictEqual(presentation(original.definition),presentation(draft.definition))||original.renderer_html!==(draft.renderer?.content??null))throw Error('Optimization changed the dashboard presentation or data interface. No update was applied; preserve the reviewed dashboard and change only its calculation and SQL.');
   }
   if(Array.isArray(job.generatedArtifacts))await saveArtifacts(db,stored.conversation_id,id,job.generatedArtifacts);
   await saveAnalysisPackage(db,stored.conversation_id,id,job.analysisPackage,draft?.renderer?draft.definition.calculationHash:null);
   await saveDashboardView(db,stored.conversation_id,id,draft);
  }
  const publicReply=(job.events||[]).filter(event=>event.type==='assistant_text'&&event.text?.trim()).map(event=>event.text).join('\n\n');
  const reply=job.status==='complete'?(publicReply||job.reply):[publicReply,(job.status==='cancelled'?'Request cancelled: ':'Request failed before changes were applied: ')+job.error].filter(Boolean).join('\n\n');
  await db.query("INSERT INTO conversation_messages(conversation_id,role,content,plan_id,agent_job_id) VALUES($1,'assistant',$2,$3,$4)",[stored.conversation_id,reply,job.status==='complete'?planId:null,id]);
  await db.query('UPDATE harness_jobs SET handled_at=now(),result_plan_id=$2,error=$3 WHERE id=$1',[id,planId,job.error||null]);
  await db.query('COMMIT');
  if(newPlanId)await createReviewDraft(newPlanId);
  return {...job,planId};
 }catch(error){
  await db.query('ROLLBACK');
  await db.query("WITH failed AS (UPDATE harness_jobs SET handled_at=now(),error=$2 WHERE id=$1 RETURNING conversation_id) INSERT INTO conversation_messages(conversation_id,role,content,agent_job_id) SELECT conversation_id,'assistant',$3,$1 FROM failed ON CONFLICT(agent_job_id) DO NOTHING",[id,error.message,'Agent changes could not be applied: '+error.message]);
  return {...job,status:'error',error:error.message};
 }finally{db.release();}
}

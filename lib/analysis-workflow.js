import {randomUUID} from 'node:crypto';

import {quote,resolveSQL,resolveStageSQL,sourceType,validateAnalysis} from './analysis-contract';
import {api} from './workflow-builder';
const settings={executionOrder:'v1',timezone:'UTC',saveDataSuccessExecution:'none',saveDataErrorExecution:'none',saveManualExecutions:false};
const rawCredential={postgres:{id:process.env.N8N_RAW_ID,name:'Analytics raw · read only'}};
function node(name,type,parameters,credentials,typeVersion=2){return {id:randomUUID(),name,type:'n8n-nodes-base.'+type,typeVersion,position:[0,0],parameters,...(credentials?{credentials}:{})};}
function connect(connections,from,to,branch=0){connections[from]??={main:[]};connections[from].main[branch]=[{node:to,type:'main',index:0}];}
function snapshotCode(snapshot){return `const r=$input.first().json,e=${JSON.stringify(snapshot)},s=r.snapshots?.[0];if(r.read_only!=='on'||r.snapshots?.length!==1||s.source_file!==e.source_file||s.sha256!==e.sha256||Date.parse(s.snapshot_at)!==Date.parse(e.snapshot_at))throw Error('Source snapshot changed or is not read-only');return $input.all();`;}
const snapshotQuery="SELECT jsonb_agg(jsonb_build_object('source_file',source_file,'sha256',sha256,'snapshot_at',snapshot_at)) snapshots,current_setting('transaction_read_only') read_only FROM _raw_meta.snapshot";
export async function compileAnalysisRun(definition,context,runId){
 if(!context.snapshot)throw Error('Install a PostgreSQL snapshot before preparing a calculation.');
 if(!process.env.N8N_RAW_ID||!process.env.N8N_MART_ID||!process.env.N8N_HEADER_ID)throw Error('Configure the three local n8n credential IDs first.');
 await validateAnalysis(definition);
 const martCredential={postgres:{id:process.env.N8N_MART_ID,name:'Analysis marts'}};
 const pg=(name,query,replacements,raw=false)=>({...node(name,'postgres',{operation:'executeQuery',query,options:replacements?{queryReplacement:replacements}:{}},raw?rawCredential:martCredential,2.8),...(raw?{retryOnFail:true,maxTries:3,waitBetweenTries:2000}:{})});
 const code=(name,jsCode)=>node(name,'code',{jsCode});
 const prefix='m_'+runId.replaceAll('-',''),tables={},children=[],nodes=[],connections={};
 function append(n){n.position=[nodes.length*220,300];if(nodes.length)connect(connections,nodes.at(-1).name,n.name);nodes.push(n);return n;}
 const trigger=node('Run approved analysis','webhook',{httpMethod:'POST',path:'analysis-'+runId,authentication:'headerAuth',responseMode:'onReceived',options:{}},{httpHeaderAuth:{id:process.env.N8N_HEADER_ID,name:'Analysis internal access'}});trigger.webhookId=randomUUID();append(trigger);
 append(pg('Read source snapshot',snapshotQuery,null,true));append(code('Validate source snapshot',snapshotCode(context.snapshot)));
 for(const [index,source] of definition.extracts.entries()){
  const columns=source.columns.map(name=>{const column=context.schema.find(c=>c.table_name===source.table&&c.column_name===name);if(!column)throw Error('Source column is unavailable: '+source.table+'.'+name);return {name,type:sourceType(column)};});
  const keys=context.primaryKeys.filter(k=>k.table_name===source.table);if(keys.length!==1||!source.columns.includes(keys[0].column_name))throw Error('Extraction requires its single-column primary key: '+source.table);
  const key=keys[0].column_name,keyType=columns.find(c=>c.name===key).type;
  if(!['uuid','text','bigint','integer','smallint'].includes(keyType))throw Error('Unsupported pagination key type.');
  tables[source.id]=prefix+'_'+index;const target='agent_marts.'+quote(tables[source.id]);
  append(pg('Create source mart '+source.id,`CREATE TABLE ${target} (${columns.map(c=>quote(c.name)+' '+c.type).join(',')},PRIMARY KEY(${quote(key)})); SELECT true AS ready;`));
  append(node('COPY source '+source.id,'httpRequest',{
   method:'POST',url:(process.env.WORKSPACE_COPY_WORKER_URL||'http://worker:3416')+'/copy/'+runId+'/'+index,
   authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',options:{timeout:1800000}
  },{httpHeaderAuth:{id:process.env.N8N_HEADER_ID,name:'Analysis internal access'}},4.2));
 }
 const isolatedNode=(name,index)=>node(name,'httpRequest',{method:'POST',url:(process.env.WORKSPACE_COPY_WORKER_URL||'http://worker:3416')+'/native/'+runId+'/'+index,authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',options:{timeout:1800000}},{httpHeaderAuth:{id:process.env.N8N_HEADER_ID,name:'Analysis internal access'}},4.2);
 for(const [index,stage] of definition.stages.entries()){
  const plan=await resolveStageSQL(stage.sql,tables,context.snapshot.snapshot_at);tables[stage.id]=prefix+'_'+(definition.extracts.length+index);
  const target='agent_marts.'+quote(tables[stage.id]);
  if(plan.isolated){append(isolatedNode('Build mart '+stage.id,index));continue;}
  append(pg('Build mart '+stage.id,`CREATE TABLE ${target} AS ${plan.sql}; ${ (stage.indexes||[]).map(columns=>`CREATE INDEX ON ${target} (${columns.map(quote).join(',')});`).join(' ')} ANALYZE ${target}; SELECT true AS ready;`));
 }
 const outputTable=prefix+'_output',output=await resolveSQL(definition.dataSql,tables);
 if(output.isolated)append(isolatedNode('Prepare dashboard result',definition.stages.length));
 else append(pg('Prepare dashboard result',`CREATE TABLE agent_marts.${quote(outputTable)} AS ${output.sql}; SELECT count(*)::text AS rows FROM agent_marts.${quote(outputTable)};`));
 append(code('Require one dashboard result',"if($input.first().json.rows!=='1')throw Error('dataSql must return exactly one row');return [{json:{valid:true}}];"));
 append(pg('Recheck source snapshot',snapshotQuery,null,true));append(code('Require unchanged snapshot',snapshotCode(context.snapshot)));
 append(code('Analysis complete',`return [{json:{runId:${JSON.stringify(runId)},complete:true}}];`));
 const workflow={name:definition.title+' · reviewed run',nodes,connections,settings:{...settings,saveDataSuccessExecution:'all',saveDataErrorExecution:'all'}};const parent=await api('/workflows','POST',workflow);
 return {transport:'postgres-copy',workflowId:parent.id,workflow,children,outputTable,tables};
}

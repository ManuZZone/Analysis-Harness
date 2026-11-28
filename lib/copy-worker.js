import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import pg from 'pg';
import copy from 'pg-copy-streams';
import {analytics} from './analytics-store';
import {quote,resolveSQL,resolveStageSQL} from './analysis-contract';
import {nativeSQL} from './native-sql';

// n8n provides only the approved run ID and extraction index, never SQL or a destination.
async function transfer(id,index,signal){
 const {rows:[run]}=await analytics.query("SELECT r.snapshot,r.blueprint->'tables' AS tables,p.definition->'extracts' AS extracts FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.id=$1 AND r.approved_at IS NOT NULL AND r.status IN ('starting','running') AND r.blueprint->>'transport'='postgres-copy'",[id]);
 const source=run?.extracts[index],target='m_'+id.replaceAll('-','')+'_'+index;
 if(!source||run.tables[source.id]!==target)throw Error('Extraction not approved');
 const columns=source.columns.map(quote).join(','),relation='agent_marts.'+quote(target);
 const reader=new pg.Client({connectionString:process.env.RAW_DATABASE_URL}),writer=new pg.Client({connectionString:process.env.COPY_MART_DATABASE_URL});
 try{
  await reader.connect();await writer.connect();
  await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const {rows:s}=await reader.query("SELECT source_file,sha256,snapshot_at,current_setting('default_transaction_read_only') AS readonly FROM _raw_meta.snapshot");
  if(s.length!==1||s[0].readonly!=='on'||s[0].sha256!==run.snapshot.sha256||s[0].source_file!==run.snapshot.source_file||+s[0].snapshot_at!==Date.parse(run.snapshot.snapshot_at))throw Error('Source snapshot differs');
  await writer.query('BEGIN');
  for(const db of [reader,writer])await db.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'; SET LOCAL IntervalStyle='postgres'; SET LOCAL statement_timeout='30min'");
  await writer.query('LOCK TABLE '+relation+' IN ACCESS EXCLUSIVE MODE NOWAIT');
  if((await writer.query('SELECT 1 FROM '+relation+' LIMIT 1')).rowCount)throw Error('Destination not empty');
  const output=reader.query(copy.to('COPY (SELECT '+columns+' FROM public.'+quote(source.table)+') TO STDOUT'));
  const input=writer.query(copy.from('COPY '+relation+' ('+columns+') FROM STDIN'));
  await pipeline(output,input,{signal});await reader.query('COMMIT');
  if(signal.aborted||!Number.isSafeInteger(input.rowCount)||input.rowCount!==output.rowCount)throw Error('Incomplete COPY');
  await writer.query('COMMIT');return input.rowCount;
 }finally{await Promise.allSettled([reader.end(),writer.end()]);}
}
async function nativeStage(id,index,signal){
 const {rows:[run]}=await analytics.query("SELECT r.snapshot,r.blueprint,p.definition FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.id=$1 AND r.approved_at IS NOT NULL AND r.status IN ('starting','running') AND r.blueprint->>'transport'='postgres-copy'",[id]);
 if(!run||index>run.definition.stages.length)throw Error('Step not approved');
 const {extracts,stages,dataSql}=run.definition,stage=stages[index],tables=Object.create(null),prefix='m_'+id.replaceAll('-','')+'_';
 for(const [i,input] of [...extracts,...stages.slice(0,index)].entries()){
  if(run.blueprint.tables[input.id]!==prefix+i)throw Error('Unrecognized input binding');tables[input.id]=prefix+i;
 }
 const target=stage?prefix+(extracts.length+index):prefix+'output';
 if(target!==(stage?run.blueprint.tables[stage.id]:run.blueprint.outputTable))throw Error('Unrecognized result binding');
 const plan=stage?await resolveStageSQL(stage.sql,tables,run.snapshot.snapshot_at):await resolveSQL(dataSql,tables);
 if(!plan.isolated)throw Error('Not an isolated SQL step');
 const writer=new pg.Client({connectionString:process.env.COPY_MART_DATABASE_URL});
 try{await writer.connect();await writer.query('BEGIN');await writer.query("SET LOCAL TIME ZONE 'UTC';SET LOCAL search_path=pg_catalog");
  await nativeSQL(writer,{sql:plan.sql,inputs:plan.relations.map(name=>({schema:'agent_marts',name})),target,indexes:stage?.indexes});
  if(signal.aborted||!(await analytics.query("SELECT 1 FROM analysis_runs WHERE id=$1 AND status IN ('starting','running')",[id])).rowCount)throw Error('Execution no longer active');
  const rows=stage?'0':(await writer.query('SELECT count(*)::text AS rows FROM agent_marts.'+quote(target))).rows[0].rows;
  await writer.query('COMMIT');return rows;
 }finally{await writer.end();}
}
export function startCopyWorker(){
 if(!process.env.COPY_MART_DATABASE_URL||!process.env.DEMO_SHARED_KEY)throw Error('Missing private COPY worker credentials');
 const key=Buffer.from(process.env.DEMO_SHARED_KEY);
 createServer(async(req,res)=>{
  const match=/^\/(copy|native)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/(0|[1-9][0-9]*)$/.exec(req.url);
  const supplied=Buffer.from(String(req.headers['x-demo-key']||''));
  if(req.method!=='POST'||!match||supplied.length!==key.length||!timingSafeEqual(supplied,key)){res.writeHead(403).end();return;}
  const controller=new AbortController();res.once('close',()=>controller.abort());
  try{const rows=await (match[1]==='native'?nativeStage:transfer)(match[2],Number(match[3]),controller.signal);res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({rows}));}
  catch(error){console.error('Approved step failed',match[1],match[2],match[3],error.code||error.name);res.writeHead(409).end('Approved step could not complete. No new result published.');}
 }).listen(3416,'0.0.0.0');
}

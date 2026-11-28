import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {contract} from './generation-contract';
import {renderGenerationDashboard} from './generation-dashboard';
import {sourceType,validateAnalysis} from './analysis-contract';

export const analytics=new pg.Pool({connectionString:process.env.ANALYTICS_DATABASE_URL});
const raw=new pg.Pool({connectionString:process.env.RAW_DATABASE_URL});
// Replacing the source database disconnects idle clients. The pool removes them; the next query reconnects.
raw.on('error',error=>console.error('Idle raw database connection closed.',error.code||'unknown'));
export async function installedSnapshotAt(){
 const result=await raw.query('SELECT snapshot_at FROM _raw_meta.snapshot');
 return result.rows.length===1?result.rows[0].snapshot_at.toISOString():null;
}
export async function sourceContext(){
 const snapshot=(await raw.query('SELECT source_file,sha256,snapshot_at FROM _raw_meta.snapshot')).rows;
 if(!snapshot.length)return {snapshot:null,schema:[],primaryKeys:[],foreignKeys:[]};
 if(snapshot.length!==1)throw new Error('Raw snapshot metadata is invalid.');
 const schema=(await raw.query("SELECT c.table_name,c.column_name,c.data_type,c.udt_name,(SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=c.udt_schema AND t.typname=c.udt_name) AS enum_values FROM information_schema.columns c WHERE c.table_schema='public' AND has_column_privilege(format('%I.%I',c.table_schema,c.table_name),c.column_name,'SELECT') ORDER BY c.table_name,c.ordinal_position")).rows;
 const primaryKeys=(await raw.query("SELECT c.relname AS table_name,a.attname AS column_name FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=ANY(i.indkey) WHERE i.indisprimary AND n.nspname='public' AND has_column_privilege(c.oid,a.attnum,'SELECT') ORDER BY c.relname,a.attnum")).rows;
 const foreignKeys=(await raw.query("SELECT src.relname AS table_name,a.attname AS column_name,dst.relname AS referenced_table,b.attname AS referenced_column FROM pg_constraint k JOIN pg_class src ON src.oid=k.conrelid JOIN pg_namespace sn ON sn.oid=src.relnamespace JOIN pg_class dst ON dst.oid=k.confrelid JOIN pg_namespace dn ON dn.oid=dst.relnamespace CROSS JOIN LATERAL unnest(k.conkey,k.confkey) AS keys(source,target) JOIN pg_attribute a ON a.attrelid=src.oid AND a.attnum=keys.source JOIN pg_attribute b ON b.attrelid=dst.oid AND b.attnum=keys.target WHERE k.contype='f' AND sn.nspname='public' AND dn.nspname='public' AND has_column_privilege(src.oid,a.attnum,'SELECT') AND has_column_privilege(dst.oid,b.attnum,'SELECT') ORDER BY src.relname,a.attnum")).rows;
 return {snapshot:JSON.parse(JSON.stringify(snapshot[0])),schema,primaryKeys,foreignKeys};
}
export async function preflightAnalysis(definition,context){
 await validateAnalysis(definition);
 for(const source of definition.extracts){
  const columns=source.columns.map(name=>{const column=context.schema.find(c=>c.table_name===source.table&&c.column_name===name);if(!column)throw Error('Preflight: source column is unavailable: '+source.table+'.'+name);return {name,type:sourceType(column)};});
  const keys=context.primaryKeys.filter(key=>key.table_name===source.table);
  if(keys.length!==1||!source.columns.includes(keys[0].column_name))throw Error('Preflight: extraction requires its single-column primary key: '+source.table);
  if(!['uuid','text','bigint','integer','smallint'].includes(columns.find(c=>c.name===keys[0].column_name).type))throw Error('Preflight: unsupported pagination key type: '+source.table);
 }
 return {ok:true};
}
export function validatePlan(p){
 if(p.clarification)return p;
 if(typeof p.title!=='string'||!p.title.trim()||typeof p.explanation!=='string')throw new Error('Invalid plan title or explanation.');
 if(!Array.isArray(p.metrics)||!p.metrics.length||new Set(p.metrics).size!==p.metrics.length||p.metrics.some(m=>!Object.hasOwn(contract.metrics,m)))throw new Error('Unknown or duplicate aggregation.');
 if(!['day','week'].includes(p.granularity)||!Number.isSafeInteger(p.windowDays)||p.windowDays<1)throw new Error('Invalid aggregation period.');
 if(!['manual','daily'].includes(p.schedule)||p.schedule==='daily'&&(!Number.isInteger(p.scheduleHour)||p.scheduleHour<0||p.scheduleHour>23))throw new Error('Choose a valid daily hour before publishing.');
 if(!Array.isArray(p.sections)||!p.sections.length||new Set(p.sections).size!==p.sections.length||p.sections.some(x=>!['summary','trend','table'].includes(x)))throw new Error('Unknown dashboard section.');
 return p;
}
export async function getPlan(id){const result=await analytics.query('SELECT * FROM plans WHERE id=$1',[id]);if(!result.rows[0])throw new Error('Plan not found.');return result.rows[0];}
export async function createDraft(prompt,definition,conversationId){
 validatePlan(definition);const id=randomUUID(),db=await analytics.connect();
 try{await db.query('BEGIN');
  const result=await db.query('INSERT INTO plans(id,prompt,definition,conversation_id) VALUES($1,$2,$3,$4) RETURNING *',[id,prompt,JSON.stringify({...definition,contractVersion:contract.version}),conversationId]);
  await db.query("INSERT INTO conversation_messages(conversation_id,role,content,plan_id) VALUES($1,'assistant',$2,$3)",[conversationId,definition.explanation,id]);
  await db.query('UPDATE conversations SET title=$2 WHERE id=$1',[conversationId,definition.title]);
  await db.query('COMMIT');return result.rows[0];
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
export async function getPublishedData(planId){
 const result=await analytics.query(`SELECT r.id,r.published_at,r.id::text AS "runId",r.plan_id::text AS "planId",r.snapshot,r.definition,
 r.period_start::text AS "from",r.period_end::text AS "to",
 COALESCE((SELECT jsonb_agg(jsonb_build_object('metric',a.metric,'bucket',a.bucket,'flow',a.flow,'value',a.value::text) ORDER BY a.metric,a.bucket,a.flow) FROM aggregates a WHERE a.run_id=r.id),'[]'::jsonb) AS rows
 FROM publication p JOIN runs r ON r.id=p.run_id WHERE p.plan_id=$1`,[planId]);
 return result.rows[0]||null;
}
export async function getDashboard(planId){
 const run=await getPublishedData(planId);if(!run)return null;
 const override=(await analytics.query('SELECT * FROM dashboard_sources WHERE plan_id=$1',[planId])).rows[0];
 let html;
 if(override){
  const response=await fetch((process.env.AGENT_URL||'http://agent:8080')+'/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({conversation_id:override.conversation_id,source:override.source,data:{...run,contract,definition:{...run.definition,...override.presentation}}}),cache:'no-store'});
  const result=await response.json();if(!response.ok)throw new Error(result.detail||'Dashboard rendering failed.');html=result.html;
 }else html=renderGenerationDashboard({...run,contract});
 return {id:run.id,published_at:run.published_at,dashboard_html:html};
}

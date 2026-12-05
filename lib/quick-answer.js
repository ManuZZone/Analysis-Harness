import {createHmac,timingSafeEqual} from 'node:crypto';
import pg from 'pg';
import {runSnapshotQuery,SnapshotPlanError} from './snapshot-query';
import {analytics} from './analytics-store';
import {nativeSQL} from './native-sql';
import {resolveSQL} from './analysis-contract';

// Bound to the owning conversation, active job and installed snapshot.
const signature=s=>createHmac('sha256',process.env.DEMO_SHARED_KEY).update('quick-answer:'+s).digest('base64url');
export function quickTicket(chat,owner,snapshot){
 const s=Buffer.from(JSON.stringify([chat,owner,snapshot,Date.now()+20*60000])).toString('base64url');return s+'.'+signature(s);
}
const raw=new pg.Pool({connectionString:process.env.RAW_DATABASE_URL,max:2,connectionTimeoutMillis:3000});
raw.on('error',()=>{});
const ident=v=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const numeric=['smallint','integer','bigint','numeric','real','double precision'];
const dates=['timestamp with time zone','timestamp without time zone','date'];
const quote=v=>'"'+v+'"';
export async function quickAnswer(ticket,job,args,exportRows){
 const [s,mac,extra]=(ticket||'').split('.');if(extra!==undefined||!s||!mac||mac.length!==43||!timingSafeEqual(Buffer.from(signature(s)),Buffer.from(mac,'ascii')))throw Error('Invalid capability');
 const [chat,owner,sha,expiry]=JSON.parse(Buffer.from(s,'base64url').toString());
 if(Date.now()>expiry||!(await analytics.query('SELECT 1 FROM conversations c JOIN harness_jobs j ON j.conversation_id=c.id WHERE c.id=$1 AND c.owner_id=$2 AND j.id=$3 AND j.handled_at IS NULL AND c.deleted_at IS NULL AND c.deleting_at IS NULL',[chat,owner,job])).rowCount)throw Error('Inactive chat');
 if(args?.plan||args?.native){
  const db=await raw.connect();try{
   await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");await db.query("SET LOCAL search_path=pg_catalog;SET LOCAL TIME ZONE 'UTC';SET LOCAL statement_timeout='60s'");
   const {rows}=await db.query('SELECT snapshot_at,sha256 FROM _raw_meta.snapshot');if(rows.length!==1||rows[0].sha256!==sha)throw Error('Snapshot changed');
   let result;
   if(args.native){
    const {sql,inputs}=args.native;if(typeof sql!=='string'||!Array.isArray(inputs))throw new SnapshotPlanError('Declare a SELECT and its input tables and columns.');
    const sources=Object.create(null);for(const entry of inputs){if(!ident(entry.table)||Object.hasOwn(sources,entry.table)||!Array.isArray(entry.columns)||!entry.columns.length||entry.columns.some(c=>!ident(c)))throw new SnapshotPlanError('Invalid input table or columns.');sources[entry.table]=entry.table;}
    const plan=await resolveSQL(sql,sources);result=await nativeSQL(db,{sql:plan.sql,inputs:inputs.filter(x=>plan.relations.includes(x.table)).map(x=>({schema:'public',name:x.table,columns:x.columns})),chat:true,exportRows});
   }else result=await runSnapshotQuery(db,args.plan);await db.query('COMMIT');return {...result,snapshotAt:rows[0].snapshot_at};
  }catch(e){await db.query('ROLLBACK');if(args.native&&['42703','42883','42P01','42601','42804','42702','42803'].includes(e.code))throw new SnapshotPlanError(String(e.message).slice(0,240));if(e.code==='57014')throw new SnapshotPlanError('Query timed out. Narrow the dates or simplify the joins; no result was returned.');throw e;}finally{db.release();}
 }
 if(!args||typeof args!=='object'||Object.keys(args).some(k=>!['table','operation','column','dateColumn','from','to'].includes(k)))throw Error('Unsupported aggregate scope');
 const {table,operation='count'}=args;
 const [column,dateColumn,from,to]=[args.column,args.dateColumn,args.from,args.to].map(v=>typeof v==='string'&&!v.trim()?undefined:v);
 if(!ident(table)||!['count','sum','avg','min','max'].includes(operation)||(operation!=='count'&&!ident(column))||(operation==='count'&&column!=null))throw Error('Invalid measure');
 const dated=from!=null||to!=null;
 if(dated!==Boolean(dateColumn)||(dated&&!ident(dateColumn)))throw Error('Invalid period');
 for(const d of [from,to])if(d!=null&&(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||new Date(d).toISOString().slice(0,10)!==d))throw Error('Invalid UTC date');
 if(from&&to&&from>=to)throw Error('Invalid date order');
 const db=await raw.connect();try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await db.query("SET LOCAL search_path=pg_catalog;SET LOCAL TIME ZONE 'UTC';SET LOCAL statement_timeout='8s'");
  const {rows:meta}=await db.query('SELECT snapshot_at,sha256 FROM _raw_meta.snapshot');if(meta.length!==1||meta[0].sha256!==sha)throw Error('Snapshot changed');
  const {rows}=await db.query(`SELECT a.attname,format_type(a.atttypid,NULL) AS type FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_attribute a ON a.attrelid=t.oid WHERE n.nspname='public' AND t.relname=$1 AND t.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped AND has_table_privilege(t.oid,'SELECT')`,[table]);
  if(!rows.length||(column&&!rows.some(c=>c.attname===column&&numeric.includes(c.type)))||(dated&&!rows.some(c=>c.attname===dateColumn&&dates.includes(c.type))))throw Error('Unsupported table or column');
  const conditions=[],values=[];for(const [d,op] of [[from,'>='],[to,'<']])if(d){values.push(d);conditions.push(quote(dateColumn)+op+'$'+values.length+'::date');}
  const expr=operation==='count'?'count(*)':operation+'('+quote(column)+')';
  const {rows:[row]}=await db.query('SELECT ('+expr+')::text AS value FROM public.'+quote(table)+(conditions.length?' WHERE '+conditions.join(' AND '):''),values);
  await db.query('COMMIT');return {table,operation,column,dateColumn,from,to,value:row.value,snapshotAt:meta[0].snapshot_at};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}

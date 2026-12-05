import net from 'node:net';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import pg from 'pg';
import copy from 'pg-copy-streams';
import {quote} from './analysis-contract.js';

const root='/run/workspace-sql';
const common=new Set('text uuid boolean smallint integer bigint numeric real date interval time timestamp timestamptz json jsonb bytea inet cidr'.split(' ').concat(['character varying','double precision','timestamp without time zone','timestamp with time zone','time without time zone','time with time zone']));
function typeName(col){
 const t=col.type;
 if(col.ns==='pg_catalog'&&(common.has(t)||(t.endsWith('[]')&&common.has(t.slice(0,-2)))))return t;
 if(col.kind==='e')return 'text';
 throw Error('Unsupported column transport type: '+t);
}
async function columns(db,schema,name){return (await db.query(`SELECT a.attname AS name,format_type(a.atttypid,NULL) AS type,y.typtype AS kind,tn.nspname AS ns FROM pg_catalog.pg_class t JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid JOIN pg_catalog.pg_type y ON y.oid=a.atttypid JOIN pg_catalog.pg_namespace tn ON tn.oid=y.typnamespace WHERE n.nspname=$1 AND t.relname=$2 AND t.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(t.oid,a.attnum,'SELECT') ORDER BY a.attnum`,[schema,name])).rows;}
async function transfer(src,dst,schema,from,to,names){
 const catalog=await columns(src,schema,from),cols=names?names.map(name=>catalog.find(c=>c.name===name)):catalog;
 if(!cols.length||cols.some(c=>!c))throw Error('Input columns unavailable in the approved data.');
 const projection=cols.map(c=>quote(c.name)).join(','),target='agent_marts.'+quote(to);
 await dst.query('CREATE TABLE '+target+' ('+cols.map(c=>quote(c.name)+' '+typeName(c)).join(',')+')');
 const input=dst.query(copy.from('COPY '+target+' ('+projection+') FROM STDIN'));
 const output=src.query(copy.to('COPY (SELECT '+projection+' FROM '+quote(schema)+'.'+quote(from)+') TO STDOUT'));
 await pipeline(output,input);if(input.rowCount!==output.rowCount)throw Error('Incomplete native transport.');
 await dst.query('ANALYZE '+target);
}
const settings="SET LOCAL TIME ZONE 'UTC';SET LOCAL DateStyle='ISO, YMD'; SET LOCAL IntervalStyle='postgres'; SET LOCAL search_path=pg_catalog";
async function session(key,user,fn){const c=new pg.Client({host:root+'/'+key+'/'+user,user,database:'workspace',port:5432,ssl:false,connectionTimeoutMillis:8000});try{await c.connect();await c.query(user==='analyst'?'BEGIN READ ONLY':'BEGIN');await c.query(settings);const result=await fn(c);await c.query('COMMIT');return result;}finally{await c.end();}}
async function lease(work){const socket=net.createConnection(root+'/control.sock');try{await once(socket,'connect');socket.write('OPEN\n');let line='';for await(const chunk of socket.iterator({destroyOnReturn:false})){line+=chunk.toString();if(line.length>33)throw Error('Invalid isolated runtime lease.');if(line.endsWith('\n'))break;}
 const key=line.trim();if(!/^[a-f0-9]{32}$/.test(key))throw Error('Isolated SQL engine unavailable.');return await work(key);
 }finally{socket.destroy();}}
// db is a pinned transaction. The trusted caller supplies approved inputs and, for a stage,
// the platform-owned mart destination. Authored SQL runs only inside the disposable database.
export async function nativeSQL(db,{sql,values=[],inputs,target,indexes=[],chat=false,exportRows}){
 return lease(async key=>{
  await session(key,'postgres',async loader=>{for(const {schema,name,as=name,columns} of inputs)await transfer(db,loader,schema,name,as,columns);});
  if(target){const out='out_'+key;
   await session(key,'stage_builder',c=>c.query({text:'CREATE TABLE agent_marts.'+quote(out)+' AS '+sql,values,queryMode:'extended'}));
   await session(key,'analyst',reader=>transfer(reader,db,'agent_marts',out,target));
   for(const ix of indexes)await db.query('CREATE INDEX ON agent_marts.'+quote(target)+' ('+ix.map(quote).join(',')+')');
   return;
  }
  return session(key,'analyst',async c=>{
   // Bound the model/browser transport without silently truncating an aggregate or a result row.
   const limit=chat?250:1;
   const payload=chat?'(SELECT json_object_agg(key,value) FROM json_each_text(row_to_json(q)))':'row_to_json(q)';
   if(chat&&exportRows){
    // JSON object keys and text values escape control characters, so CSV needs no quoting here.
    const output=c.query(copy.to('COPY (SELECT '+payload+'::text FROM (\n'+sql+"\n) q) TO STDOUT WITH (FORMAT csv, DELIMITER E'\\x1e', QUOTE E'\\x1f')"));
    await exportRows(output);return {};
   }
   const wrapped='WITH returned AS MATERIALIZED (SELECT '+payload+'::text AS item FROM (\n'+sql+'\n) q LIMIT '+(limit+1)+') SELECT CASE WHEN count(*)<='+limit+' AND coalesce(sum(octet_length(item)),0)<=1048576 THEN json_agg(item) END AS payload,count(*)::int AS n FROM returned';
   const {rows:[row]}=await c.query({text:wrapped,values,queryMode:'extended'});
   if(row.n&&!row.payload)throw Error('Result too large; aggregate or narrow the output.');return {rows:(row.payload||[]).map(item=>JSON.parse(item))};
  });
 });
}

// Compile a model-authored aggregate plan against the catalog inside the pinned snapshot.
// No caller SQL, unverified identifiers, row projections or arbitrary return types.
const identifier=/^[a-z_][a-z0-9_]{0,62}$/;
const numeric=new Set(['int2','int4','int8','numeric','float4','float8']);
const quote=s=>'"'+s+'"';
const invalid=message=>{throw new SnapshotPlanError(message);};
export class SnapshotPlanError extends Error{}
export async function runSnapshotQuery(db,{table,joins=[],filters=[],measures,groups=[],offset=0}){
 if(!Number.isSafeInteger(offset)||offset<0)invalid('Use the nonnegative nextOffset returned by the previous page.');
 const names=[table,...joins.map(j=>j.table)];
 if(names.some(n=>typeof n!=='string'||!identifier.test(n))||!measures?.length)invalid('Use public table names and at least one aggregate.');
 const {rows}=await db.query(
  `SELECT t.relname,a.attname,y.typname,y.typtype FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
   JOIN pg_attribute a ON a.attrelid=t.oid JOIN pg_type y ON y.oid=a.atttypid
   WHERE n.nspname='public' AND t.relkind IN ('r','p') AND t.relname=ANY($1::text[]) AND a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(t.oid,a.attnum,'SELECT')`,[names]);
 const values=[];
 function bind(v){if(!['boolean','string','number'].includes(typeof v))invalid('Expected a scalar filter value.');values.push(v);return '$'+values.length;}
 function field(ref){const m=typeof ref==='string'&&/^t(0|[1-9][0-9]*)[.]([a-z_][a-z0-9_]{0,62})$/.exec(ref);
  const col=m&&rows.find(c=>c.relname===names[Number(m[1])]&&c.attname===m[2]);if(!col)invalid('Unknown field. Use t0.column for the base and t1.column onwards for joins.');
  return {...col,sql:'t'+m[1]+'.'+quote(m[2]),index:Number(m[1])};}
 function conditions(items){return items.map(({field:ref,op,values:list=[]})=>{
  const {sql}=field(ref);if(op==='is_null'||op==='not_null')return sql+(op==='is_null'?' IS NULL':' IS NOT NULL');
  if(!Array.isArray(list)||!list.length)invalid('Filter needs values.');
  if(op==='in'||op==='not_in')return sql+(op==='in'?' IN (':' NOT IN (')+list.map(bind).join(',')+')';
  const ops=new Map([['eq','='],['ne','<>'],['gte','>='],['gt','>'],['lte','<='],['lt','<']]);
  if(!ops.has(op)||list.length!==1)invalid('Invalid filter comparison.');return sql+ops.get(op)+bind(list[0]);
 }).join(' AND ');}
 if(names.some(n=>!rows.some(c=>c.relname===n)))invalid('Table is unavailable in this snapshot.');
 let source='public.'+quote(table)+' t0';
 joins.forEach(({kind,table,left,right,leftPrefix,rightPrefix},i)=>{const a=field(left),b=field(right);
  if(a.index>i||b.index!==i+1||!['left','inner'].includes(kind))invalid('Join a previous alias to a field of the new alias.');
  const key=(c,p)=>p==null||p===''?c.sql:'('+bind(p)+'::text || '+c.sql+'::text)';
  source+=(kind==='left'?' LEFT':' INNER')+' JOIN public.'+quote(table)+' t'+(i+1)+' ON '+key(a,leftPrefix)+'='+key(b,rightPrefix);
 });
 const dims=groups.map(({field:ref,values:list=[],period},i)=>{const c=field(ref);let expr;
  if(period){if(!['day','week','month','year'].includes(period)||!['date','timestamp','timestamptz'].includes(c.typname))invalid('Invalid date grouping.');expr='date_trunc('+bind(period)+'::text,'+c.sql+')::date';}
  else if(list.length){expr='CASE '+list.map(v=>'WHEN '+c.sql+'='+bind(v)+' THEN '+bind(v)+'::text').join(' ')+' ELSE NULL END';}
  else if(c.typtype==='e'||c.typname==='bool')expr=c.sql+'::text';else invalid('Group by catalog enum, boolean, date period, or explicitly named categories.');
  return expr+' AS g'+i;});
 const metrics=measures.map(({op,field:ref,filters:scope=[]},i)=>{const c=ref?field(ref):null;
  if(!['distinct','count','sum','avg','min','max'].includes(op)||(!c&&op!=='count')||(!['distinct','count'].includes(op)&&!numeric.has(c.typname)))invalid('Use count, distinct, or a numeric measure.');
  const expr=op==='distinct'?'count(DISTINCT '+c.sql+')':op+'('+(c?.sql||'*')+')';return '('+expr+(scope.length?' FILTER (WHERE '+conditions(scope)+')':'')+')::text AS m'+i;});
 const ord=dims.map((_,i)=>i+1).join(',');const sql='SELECT '+[...dims,...metrics].join(',')+' FROM '+source+(filters.length?' WHERE '+conditions(filters):'')+(ord?' GROUP BY '+ord+' ORDER BY '+ord:'')+' LIMIT 251 OFFSET '+bind(offset)+'::bigint';
 const result=await db.query({text:sql,values,rowMode:'array'});
 return {groups:groups.map(g=>g.field),measures:measures.map(m=>m.label),rows:result.rows.slice(0,250),nextOffset:result.rows.length>250?offset+250:null};
}

import {normalizeDashboardParameters} from '../lib/dashboard-parameters.js';
import {withIsolatedPostgres} from './workspace.mjs';

const idPattern=/^[a-z][a-z0-9_]{0,62}$/;
// Expand logical mart IDs, not arbitrary client-supplied PostgreSQL relation names.
function expand(sql,available){return sql.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g,(_,id)=>{
 if(!available.has(id))throw Error('Unknown or forward mart reference: '+id);return 'agent_marts."'+id+'"';
});}
function dataRow(rows){if(rows.length!==1||!rows[0].data||typeof rows[0].data!=='object'||Array.isArray(rows[0].data))throw Error('Expected one data object.');return rows[0].data;}

// loadApproved is supplied by the trusted caller and must return the authorized
// columns and a Postgres text COPY stream for this run's pinned snapshot.
export async function readIsolatedPackage({image,definition,snapshotAt,loadApproved,viewSql,viewParameters}){
 const utc=new Date(snapshotAt).toISOString(),ids=new Set();
 const name=id=>{if(typeof id!=='string'||!idPattern.test(id)||ids.has(id))throw Error('Invalid or duplicate mart ID.');return id;};
 return withIsolatedPostgres(image,async workspace=>{
  for(const source of definition.extracts){const id=name(source.id),{columns,stream}=await loadApproved(source);
   if(columns.length!==source.columns.length||columns.some((c,i)=>c.name!==source.columns[i]))throw Error('Approved columns differ from the declared extraction.');
   await workspace.load(id,columns,stream);ids.add(id);
  }
  for(const stage of definition.stages){const id=name(stage.id);
   await workspace.stage(id,expand(stage.sql,ids).replaceAll('{{@snapshot_at}}',`(TIMESTAMPTZ '${utc}')`));ids.add(id);
  }
  const data=dataRow(await workspace.read(expand(definition.dataSql,ids)));
  if(viewSql==null)return {data};
  const {sql,bindings}=normalizeDashboardParameters(expand(viewSql,ids));
  // Existing positional views receive already-ordered bindings from the caller;
  // named view parameters keep the exact first-appearance order, including zero.
  const params=Array.isArray(viewParameters)?viewParameters:bindings.map(key=>viewParameters[key]);
  return {data,view:dataRow(await workspace.read(sql,params))};
 });
}

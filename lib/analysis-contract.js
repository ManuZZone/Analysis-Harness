import {parse} from 'libpg-query';
const identifier=/^[a-z][a-z0-9_]*$/;
export const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
const functions=new Set('abs avg bool_and bool_or ceil ceiling coalesce concat concat_ws count date_part date_trunc extract floor greatest json_agg json_build_array json_build_object jsonb_agg jsonb_array_elements jsonb_array_elements_text jsonb_array_length jsonb_build_array jsonb_build_object jsonb_each jsonb_object_agg jsonb_strip_nulls least length lower max min nullif pg_input_is_valid replace round row_number split_part string_agg strpos substring sum to_char to_json to_jsonb trim btrim ltrim rtrim unnest upper timezone initcap regexp_split_to_table'.split(' '));
async function planSelect(sql,tables,{view=false,onParameter}={}){
 let isolated=false;const relations=new Set();
 if(typeof sql!=='string'||!sql.trim())throw new Error('A nonempty SELECT query is required.');
 const ast=await parse(sql);
 if(ast.stmts?.length!==1||!ast.stmts[0].stmt.SelectStmt)throw new Error('Only one SELECT statement is allowed.');
 function walk(node,ctes){
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){for(const item of node)walk(item,ctes);return;}
  for(const tag of Object.keys(node))if(tag.endsWith('Stmt')&&tag!=='SelectStmt')throw new Error('SQL mutations and writable CTEs are not allowed.');
  if(node.ParamRef){
   const {number}=node.ParamRef;
   if(!view||!onParameter||!Number.isSafeInteger(number)||number<1)throw new Error('Unexpected SQL parameter.');
   onParameter(number);
  }
  const select=node.SelectStmt;
  if(select){
   if(select.intoClause||select.lockingClause?.length)throw new Error('SELECT INTO and row locking are not supported.');
   const local=new Set(ctes),declarations=select.withClause?.ctes||[];
   if(select.withClause?.recursive)for(const item of declarations)local.add(item.CommonTableExpr.ctename);
   for(const item of declarations){walk(item,local);local.add(item.CommonTableExpr.ctename);}
   for(const [key,value] of Object.entries(select))if(key!=='withClause')walk(value,local);
   return;
  }
  const ref=node.RangeVar;
  if(ref){
   if(ref.catalogname)throw new Error('Cross-database references are not allowed.');
   if(ref.schemaname==='agent_marts'){relations.add(ref.relname);if(!tables.has(ref.relname))throw new Error('Query references a mart outside this run.');}
   else if(ref.schemaname||!ctes.has(ref.relname))throw new Error('Use declared datamart placeholders, not external tables: '+ref.relname);
  }
  for(const names of [node.A_Expr?.name,node.SortBy?.useOp])if(names?.length>1&&(names.length!==2||names[0].String.sval!=='pg_catalog'))isolated=true;
  if(node.FuncCall){const parts=node.FuncCall.funcname.map(part=>part.String.sval);const name=parts.at(-1).toLowerCase();if(!functions.has(name)||parts.length>2||(parts.length===2&&parts[0]!=='pg_catalog'))isolated=true;}
  if(node.TypeName){const parts=node.TypeName.names?.map(part=>part.String.sval)||[];const types=new Set('text varchar bpchar uuid bool boolean timestamp timestamptz date time timetz interval numeric decimal real float4 float8 int2 int4 int8 smallint integer bigint json jsonb'.split(' '));if(!types.has(parts.at(-1))||parts.length>2||(parts.length===2&&parts[0]!=='pg_catalog'))isolated=true;}
  for(const value of Object.values(node))walk(value,ctes);
 }
 walk(ast.stmts[0].stmt,new Set());
 return {sql:sql.trim().replace(/;\s*$/,''),isolated,relations:[...relations]};
}
export async function resolveSQL(sql,tables,options){
 const expanded=sql.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g,(_,name)=>{if(!Object.hasOwn(tables,name))throw new Error('Unknown or forward datamart dependency: '+name);return 'agent_marts.'+quote(tables[name]);});
 return planSelect(expanded,new Set(Object.values(tables)),options);
}
export async function resolveStageSQL(sql,tables,snapshotAt){
 const token='{{@snapshot_at}}';
 if(!sql.includes(token))return resolveSQL(sql,tables);
 if(snapshotAt===null)return resolveSQL(sql.replaceAll(token,'(NULL::timestamptz)'),tables);
 if(typeof snapshotAt!=='string'||!Number.isFinite(Date.parse(snapshotAt)))throw Error('A valid run snapshot timestamp is required.');
 const utc=new Date(snapshotAt).toISOString();
 return resolveSQL(sql.replaceAll(token,`(TIMESTAMPTZ '${utc}')`),tables);
}
export async function validateAnalysis(definition){
 if(definition.version!==1||typeof definition.title!=='string'||!definition.title.trim()||typeof definition.explanation!=='string')throw new Error('Invalid analysis definition.');
 if(!Array.isArray(definition.extracts)||!definition.extracts.length||!Array.isArray(definition.stages)||!Array.isArray(definition.checks)||typeof definition.dataSql!=='string')throw new Error('Analysis requires extracts, stages, a checks array (may be empty) and dataSql.');
 const tables={};
 for(const source of definition.extracts){
  if(!identifier.test(source.id)||tables[source.id]||!identifier.test(source.table)||!Array.isArray(source.columns)||!source.columns.length||source.columns.some(column=>!identifier.test(column))||new Set(source.columns).size!==source.columns.length)throw new Error('Invalid source extraction.');
  tables[source.id]='validation_'+source.id;
 }
 for(const stage of definition.stages){
  if(!identifier.test(stage.id)||tables[stage.id])throw new Error('Invalid or duplicate datamart.');
  await resolveStageSQL(stage.sql,tables,null);
  for(const columns of stage.indexes||[])if(!Array.isArray(columns)||!columns.length||columns.some(column=>!identifier.test(column)))throw new Error('Invalid index.');
  tables[stage.id]='validation_'+stage.id;
 }
 for(const check of definition.checks){if(typeof check.name!=='string'||!check.name)throw new Error('Name every reconciliation check.');await resolveSQL(check.sql,tables);}
 await resolveSQL(definition.dataSql,tables);return definition;
}
export function sourceType(column){
 if(column.data_type==='USER-DEFINED')return 'text';
 if(column.data_type==='ARRAY'){const types={_uuid:'uuid[]',_text:'text[]',_varchar:'text[]',_int4:'integer[]',_int8:'bigint[]',_numeric:'numeric[]',_bool:'boolean[]'};if(!types[column.udt_name])throw new Error('Unsupported source array type: '+column.udt_name);return types[column.udt_name];}
 const types={'character varying':'text',character:'text',text:'text',uuid:'uuid',boolean:'boolean',smallint:'smallint',integer:'integer',bigint:'bigint',numeric:'numeric',real:'real','double precision':'double precision',json:'json',jsonb:'jsonb',date:'date','timestamp without time zone':'timestamp','timestamp with time zone':'timestamptz','time without time zone':'time',interval:'interval'};
 if(!types[column.data_type])throw new Error('Unsupported source type: '+column.data_type);return types[column.data_type];
}

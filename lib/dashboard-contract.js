import {resolveSQL} from './analysis-contract';
import {dashboardParameterNames,normalizeDashboardParameters} from './dashboard-parameters';
const field=/^[a-z][a-z0-9_]*$/;
const scalarFormats=new Set(['text','integer','decimal-0','decimal-2','usd-2']);
const isText=value=>typeof value==='string'&&value.trim().length>0;
export function validateDashboard(definition){
 const d=definition;
 if(d.rendererArtifact!==undefined&&!isText(d.rendererArtifact))throw Error('Declare a renderer artifact path.');
 if(d.presentation!==undefined&&(!d.presentation||typeof d.presentation!=='object'||Array.isArray(d.presentation)||Object.keys(d.presentation).some(key=>!['cards','collapsibles'].includes(key))||d.presentation.cards!==undefined&&d.presentation.cards!=='rounded'||d.presentation.collapsibles!==undefined&&d.presentation.collapsibles!=='advanced'))throw Error('Unsupported presentation options.');
 if(d.chart?.valueFormat!==undefined&&!['integer','decimal-2'].includes(d.chart.valueFormat))throw Error('Unsupported chart number format.');
 if(d.version!==1||!isText(d.title)||!isText(d.dateLabel)||!/^[a-f0-9]{64}$/.test(d.calculationHash)||!isText(d.sqlArtifact))throw Error('Invalid dashboard definition.');
 function column(c,details=false,links=false){
  if(!c||!field.test(c.field)||!isText(c.label))throw Error('Invalid dashboard field.');
  if(scalarFormats.has(c.format))return;
  if(c.format==='link'&&links&&typeof c.hrefTemplate==='string'&&/^\/(?:[a-z-]+|\{[a-z][a-z0-9_]*\})(?:\/(?:[a-z-]+|\{[a-z][a-z0-9_]*\}))*$/.test(c.hrefTemplate))return;
  if(c.format==='details'&&details&&Array.isArray(c.fields)&&c.fields.length&&isText(c.note)){
   c.fields.forEach(item=>column(item));
   if(c.filter&&(!field.test(c.filter.field)||typeof c.filter.equals!=='string'))throw Error('Invalid detail filter.');
   return;
  }
  throw Error('Unsupported dashboard field format.');
 }
 if(!Array.isArray(d.kpis)||!d.kpis.length||!Array.isArray(d.columns)||!d.columns.length||!Array.isArray(d.rowDetails))throw Error('Dashboard requires metrics, columns and row details.');
 d.kpis.forEach(c=>column(c));d.columns.forEach(c=>column(c,true,true));d.rowDetails.forEach(c=>column(c,false,true));
 const keys=d.columns.map(c=>c.sortKey).filter(key=>key!=null);
 if(keys.some(key=>typeof key!=='string'||!field.test(key)))throw Error('A dashboard sort key must be a field identifier; omit it for a display-only column.');
 if(!keys.includes(d.initialSort?.key)||!['asc','desc'].includes(d.initialSort?.direction))throw Error('The initial dashboard sort must name a declared sort key and use asc or desc.');
 if(!isText(d.chart?.title)||!field.test(d.chart.dateField)||!field.test(d.chart.valueField))throw Error('Invalid daily chart.');
 if(!Array.isArray(d.methodology)||!d.methodology.length||d.methodology.some(item=>!isText(item.title)||!isText(item.text))||!Array.isArray(d.notices)||d.notices.some(item=>!isText(item)))throw Error('Dashboard requires methodology and disclosures.');
 return d;
}
export function presentationBasis(definition){
 const basis=structuredClone(definition);delete basis.presentation;delete basis.chart.valueFormat;delete basis.rendererArtifact;
 const numeric=['integer','decimal-0','decimal-2'];
 for(const column of [...basis.kpis,...basis.columns,...basis.rowDetails]){
  if(numeric.includes(column.format))column.format='number';
  for(const field of column.fields||[])if(numeric.includes(field.format))field.format='number';
 }
 return basis;
}
export async function compileViewSQL(source,tables){
 const {sql:normalized,bindings:named}=normalizeDashboardParameters(source);
 const positions=new Set(),available=named.length?named:dashboardParameterNames;
 const plan=await resolveSQL(normalized,tables,{view:true,onParameter(position){
  if(position>available.length)throw Error('Unexpected dashboard SQL parameter: $'+position+'.');
  positions.add(position);
 }});
 const count=Math.max(0,...positions);
 if(positions.size!==count||(named.length&&named.length!==count))throw Error('Use consecutive positional parameters or use named dashboard parameters.');
 return {...plan,bindings:available.slice(0,count)};
}
export async function validateViewSQL(sql,tables){return (await compileViewSQL(sql,tables)).sql;}
export function viewParameters(input,definition,bindings=dashboardParameterNames){
 const end=new Date();end.setUTCHours(0,0,0,0);
 const start=new Date(end);start.setUTCDate(start.getUTCDate()-7);
 const defaults={from:start.toISOString(),to:end.toISOString(),search:'',sortKey:definition.initialSort.key,sortDirection:definition.initialSort.direction,pageIndex:'0'};
 input={...input};
 for(const [name,value] of Object.entries(defaults))if(input[name]===undefined&&!bindings.includes(name))input[name]=value;
 const utc=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value.replace(/(?<=:\d{2})Z$/,'.000Z');
 if(!utc(input.from)||!utc(input.to)||Date.parse(input.from)>=Date.parse(input.to))throw Error('Choose a valid UTC interval with start before end.');
 if(typeof input.search!=='string'||typeof input.sortKey!=='string'||!definition.columns.some(c=>c.sortKey===input.sortKey)||!['asc','desc'].includes(input.sortDirection))throw Error('Invalid search or sort parameters.');
 if(typeof input.pageIndex!=='string'||!/^\d+$/.test(input.pageIndex)||BigInt(input.pageIndex)>((2n**63n-1n)/50n-1n))throw Error('Invalid page index.');
 return [input.from,input.to,input.search,input.sortKey,input.sortDirection,input.pageIndex,50];
}
export function validateViewData(data,parameters,definition,bindings=dashboardParameterNames){
 if(!data||typeof data!=='object'||Array.isArray(data)||!data.kpis||!Array.isArray(data.daily)||!Array.isArray(data.table?.rows))throw Error('Invalid dashboard query result.');
 const echoes=[['period','from'],['period','to'],['table','search'],['table','sort_key'],['table','sort_direction'],['table','page_index'],['table','page_size']];
 if(echoes.some(([section,key],i)=>!bindings.includes(dashboardParameterNames[i])&&data[section]?.[key]===undefined)){
  data={...data,period:{timezone:'UTC',...data.period},table:{...data.table}};
  echoes.forEach(([section,key],i)=>{if(!bindings.includes(dashboardParameterNames[i])&&data[section][key]===undefined)data[section][key]=String(parameters[i]);});
 }
 if(!data.period)throw Error('Invalid dashboard query result.');
 function decimals(value){if(typeof value==='number')throw Error('Dashboard numbers must be decimal strings.');if(value&&typeof value==='object')Object.values(value).forEach(decimals);}
 decimals(data);
 for(const field of ['period_total','filtered_total','page_index','page_size','page_count','returned_count'])if(typeof data.table[field]!=='string'||!/^\d+$/.test(data.table[field]))throw Error('Invalid pagination result.');
 if(Date.parse(data.period.from)!==Date.parse(parameters[0])||Date.parse(data.period.to)!==Date.parse(parameters[1])||data.period.timezone!=='UTC'||data.table.search!==parameters[2]||data.table.sort_key!==parameters[3]||data.table.sort_direction!==parameters[4]||BigInt(data.table.page_index)!==BigInt(parameters[5])||data.table.page_size!=='50'||data.table.rows.length>50||BigInt(data.table.returned_count)!==BigInt(data.table.rows.length))throw Error('Dashboard response does not match the requested filters.');
 if(typeof data.table.has_next!=='boolean'||typeof data.table.has_previous!=='boolean')throw Error('Invalid pagination navigation.');
 function fields(row,columns){
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Invalid dashboard row.');
  for(const column of columns){
   if(!Object.hasOwn(row,column.field))throw Error('Dashboard field is missing: '+column.field);
   const value=row[column.field];if(value===null)continue;
   if(column.format==='details'){
    if(!Array.isArray(value))throw Error('Details must be an array.');
    for(const item of value){fields(item,column.fields);if(column.filter&&typeof item[column.filter.field]!=='string')throw Error('Detail filter field is missing.');}
   }else if(typeof value!=='string'||(['integer','decimal-0','decimal-2','usd-2'].includes(column.format)&&!(/^-?\d+(?:\.\d+)?$/).test(value)))throw Error('Invalid dashboard field type: '+column.field);
  }
 }
 fields(data.kpis,definition.kpis);for(const row of data.table.rows)fields(row,[...definition.columns,...definition.rowDetails]);
 const chartNumber=definition.chart.valueFormat==='decimal-2'?/^-?\d+(?:\.\d+)?$/:/^\d+$/;
 for(const point of data.daily){
  if(!point||typeof point[definition.chart.dateField]!=='string')throw Object.assign(Error('The daily chart is missing its date text field: '+definition.chart.dateField+'.'),{code:'DASHBOARD_CHART_DATE'});
  if(typeof point[definition.chart.valueField]!=='string'||!chartNumber.test(point[definition.chart.valueField]))throw Object.assign(Error('The daily chart field '+definition.chart.valueField+' must contain '+(definition.chart.valueFormat==='decimal-2'?'decimal':'nonnegative integer')+' values encoded as text. The returned data does not match this format.'),{code:'DASHBOARD_CHART_VALUE'});
 }
 return data;
}

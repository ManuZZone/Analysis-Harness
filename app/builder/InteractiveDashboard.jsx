'use client';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
import {Fragment,useEffect,useRef,useState} from 'react';
import './interactive-dashboard.css';
import DashboardFrame,{QueryLoadingOverlay} from './DashboardFrame';
import {dashboardLink} from '../../lib/dashboard-links';
function lastWeek(){const end=new Date(new Date().toISOString().slice(0,10)+'T00:00:00.000Z'),start=new Date(end);start.setUTCDate(start.getUTCDate()-7);return {from:start.toISOString().slice(0,10),to:end.toISOString().slice(0,10)};}
function previousDay(date){const d=new Date(date+'T00:00:00.000Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}
function format(value,kind){
 if(value===null||value===undefined)return 'Unavailable';
 const text=String(value);if(kind==='text'||kind==='link'||!/^[-]?\d+(?:\.\d+)?$/.test(text))return text;
 const digits=['usd-2','decimal-2'].includes(kind)?2:0,negative=text.startsWith('-'),[whole,fraction='']=text.replace(/^-/,'').split('.'),scale=10n**BigInt(digits);
 const rounded=BigInt(whole)*scale+BigInt(fraction.slice(0,digits).padEnd(digits,'0')||'0')+(fraction[digits]>='5'?1n:0n);
 return (negative?'-':'')+(kind==='usd-2'?'$':'')+(rounded/scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',')+(digits?'.'+(rounded%scale).toString().padStart(digits,'0'):'');
}
function Scalar({row,column,exact=false}){
 const value=row[column.field],label=format(value,column.format),href=column.format==='link'?dashboardLink(row,column):null;
 return <>{href?<a href={href} target="_blank" rel="noopener noreferrer">{label}</a>:<span title={value===null?'Unavailable':String(value??'')}>{label}</span>}{exact&&value!==null&&value!==undefined&&['usd-2','decimal-0','decimal-2'].includes(column.format)&&<code className="view-exact">{value}</code>}</>;
}
function Cell({row,column,open=false}){
 if(column.format!=='details')return <Scalar row={row} column={column}/>;
 const entries=(row[column.field]||[]).filter(item=>!column.filter||item[column.filter.field]===column.filter.equals);
 if(!entries.length)return <span>No categories</span>;
 return <details className="view-category" open={open}><summary>{entries.length} {entries.length===1?'category':'categories'}</summary><p>{column.note}</p>{entries.map((entry,index)=><dl key={index}>{column.fields.map(field=><div key={field.field}><dt>{field.label}</dt><dd><Scalar row={entry} column={field} exact/></dd></div>)}</dl>)}</details>;
}
async function api(id,body,signal,endpoint){const response=await fetch(endpoint||appPath('/api/dashboard-views/')+id,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal,cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Dashboard request failed.');return data;}
async function latestView(id,signal,endpoint){
 const view=await api(id,null,signal,endpoint);
 if(endpoint)return view;
 if(view.approvedAt||!view.canEdit||!view.candidates[0])return view;
 return api(id,{action:'approve',hash:view.hash,runId:view.candidates[0].id},signal);
}
export default function InteractiveDashboard({id,standalone=false,canOpenWorkflow=false,onQueryEvent,onSelectElement,onRecalculate,onResultUpdated,actionsTarget,recalculating=false,refreshKey,endpoint}){
 const [view,setView]=useState(null),[tab,setTab]=useState('overview');
 const advancedRef=useRef(null);const [detailColumn,setDetailColumn]=useState(null);
 function showDetails(index,column=null){setExpanded(index);setDetailColumn(column);if(advancedRef.current){advancedRef.current.open=true;advancedRef.current.querySelector('summary')?.focus({preventScroll:true});advancedRef.current.scrollIntoView({block:'start'});}}
 const [filters,setFilters]=useState(null),[dates,setDates]=useState(()=>{const period=lastWeek();return {from:period.from,through:previousDay(period.to)};});
 const [result,setResult]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[expanded,setExpanded]=useState(null);
 useEffect(()=>{let ignore=false;const controller=new AbortController();latestView(id,controller.signal,endpoint).then(next=>{if(ignore)return;setView(next);const period=lastWeek();setFilters({from:period.from+'T00:00:00.000Z',to:period.to+'T00:00:00.000Z',search:'',sortKey:next.definition.initialSort.key,sortDirection:next.definition.initialSort.direction,pageIndex:'0'});}).catch(e=>{if(!ignore)setError(e.message);});return()=>{ignore=true;controller.abort();};},[id,refreshKey]);
 useEffect(()=>{
  if(!view?.approvedAt||view.renderer||!filters)return;
  let ignore=false;const controller=new AbortController();setLoading(true);setError('');
  api(id,{action:'query',...filters},controller.signal,endpoint).then(next=>{if(!ignore){setResult(next);setExpanded(null);}}).catch(e=>{if(!ignore)setError(e.message);}).finally(()=>{if(!ignore)setLoading(false);});
  return()=>{ignore=true;controller.abort();};
 },[id,view?.approvedAt,view?.provenance?.runId,filters]);
 useEffect(()=>{
  if(!view||(!standalone&&view.approvedAt))return;
  let cancelled=false,timer;
  const refresh=async()=>{try{const next=await latestView(id,undefined,endpoint);if(!cancelled)setView(next);}catch(e){if(!cancelled)setError(e.message);}finally{if(!cancelled)timer=setTimeout(refresh,15000);}};
  timer=setTimeout(refresh,15000);return()=>{cancelled=true;clearTimeout(timer);};
 },[id,Boolean(view),view?.approvedAt,standalone]);
 function applyDates(event){event.preventDefault();const end=new Date(dates.through+'T00:00:00.000Z');end.setUTCDate(end.getUTCDate()+1);const from=new Date(dates.from+'T00:00:00.000Z');if(!Number.isFinite(+end)||!Number.isFinite(+from)||from>=end){setError('Choose a valid start and end date.');return;}setFilters(previous=>({...previous,from:from.toISOString(),to:end.toISOString(),pageIndex:'0'}));}
 function resetDates(){const period=lastWeek();setDates({from:period.from,through:previousDay(period.to)});setFilters(previous=>({...previous,from:period.from+'T00:00:00.000Z',to:period.to+'T00:00:00.000Z',pageIndex:'0'}));}
 if(!view)return <section className="interactive-view"><p role={error?'alert':'status'}>{error||'Loading dashboard review…'}</p></section>;
 if(!view.approvedAt)return <section className="interactive-view"><h2>{view.definition.title}</h2><p role={error?'alert':'status'}>{error||'Waiting for a compatible published result. The dashboard will load automatically.'}</p></section>;
 if(view.renderer)return <DashboardFrame key={view.id+':'+view.hash+':'+view.provenance?.runId} view={view} endpoint={endpoint} standalone={standalone} canOpenWorkflow={canOpenWorkflow} onQueryEvent={onQueryEvent} onSelectElement={onSelectElement} onRecalculate={onRecalculate} onResultUpdated={onResultUpdated} actionsTarget={actionsTarget} recalculating={recalculating}/>;
 const d=view.definition,data=result?.data,table=data?.table,provenance=result?.provenance||view.provenance;
 const advanced=d.presentation?.collapsibles==='advanced',selectedRow=expanded===null?null:table?.rows[expanded];
 const review=(<details className="view-review"><summary>{view.approvedAt?'View approved SQL and display contract':'Review SQL and display contract'}</summary><p>View revision: <code>{id}</code></p><p>SHA-256: <code>{view.hash}</code></p><pre>{view.sql}</pre><pre>{JSON.stringify(d,null,2)}</pre></details>);
 const provenanceDetails=provenance?(<details className="view-provenance"><summary>Snapshot and calculation provenance</summary><dl><div><dt>Snapshot</dt><dd>{provenance.snapshot.snapshot_at}</dd></div><div><dt>Source file</dt><dd>{provenance.snapshot.source_file}</dd></div><div><dt>Snapshot SHA-256</dt><dd><code>{provenance.snapshot.sha256}</code></dd></div><div><dt>Run</dt><dd><code>{provenance.runId}</code></dd></div><div><dt>Published</dt><dd>{provenance.publishedAt}</dd></div><div><dt>Last view query</dt><dd>{provenance.queriedAt||'Not queried yet'}</dd></div></dl>{canOpenWorkflow&&<a href={appPath('/api/n8n/open?workflow=')+encodeURIComponent(provenance.workflowId)} target="_blank" rel="noopener noreferrer">View calculation in n8n</a>}<p>Reusing this run does not refresh the source snapshot.</p></details>):null;
 const exactMetrics=data?(<details className="view-exact-metrics"><summary>Exact metric values</summary><dl>{d.kpis.map(metric=><div key={metric.field}><dt>{metric.label}</dt><dd><code>{data.kpis[metric.field]??'Unavailable'}</code></dd></div>)}</dl></details>):null;
 const notices=(<div className="view-notices">{d.notices.map(notice=><p key={notice}>{notice}</p>)}</div>);
 const max=data?.daily.reduce((m,p)=>BigInt(p[d.chart.valueField])>m?BigInt(p[d.chart.valueField]):m,0n)||1n;
 return <div className="frame-shell standard-view-shell"><section inert={loading} className={"interactive-view"+(d.presentation?.cards==='rounded'?' view-rounded':'')} aria-label={d.title}>
  <header className="view-heading"><h2>{d.title}</h2>{!endpoint&&<a href={appPath('/builder/views/')+id} target="_blank" rel="noopener noreferrer">Open dashboard</a>}</header>
  <p className="view-scope">Fixed snapshot · not live data. Scheduled refresh is not enabled.</p>
  {error&&<div className="view-error" role="alert"><strong>Unable to load results</strong><p>{error}</p>{result&&<p>The last complete result remains below with its original interval.</p>}{view.approvedAt&&<button type="button" onClick={()=>setFilters({...filters})}>Retry query</button>}</div>}
  {provenance&&<p className="view-scope">Snapshot: <time>{provenance.snapshot.snapshot_at}</time> · {provenance.verification||'Reference comparison not certified.'}</p>}
  {view.approvalSourceId&&<p className="view-scope">Presentation update · approved query and calculation reused. No new workflow execution.</p>}
  {!advanced&&review}
   <>
   {!advanced&&provenanceDetails}
   <form className="view-dates" onSubmit={applyDates}><fieldset><legend>{d.dateLabel}</legend><label>From<input required type="date" value={dates.from} onChange={e=>setDates({...dates,from:e.target.value})}/></label><label>Through (inclusive)<input required type="date" value={dates.through} onChange={e=>setDates({...dates,through:e.target.value})}/></label></fieldset><div className="view-date-actions"><button className="view-primary" type="submit">Apply dates</button><button type="button" onClick={resetDates}>Last 7 complete days</button></div></form>
   <nav className="view-tabs" aria-label="Dashboard sections"><button type="button" aria-pressed={tab==='overview'} onClick={()=>setTab('overview')}>Overview</button><button type="button" aria-pressed={tab==='methodology'} onClick={()=>setTab('methodology')}>Methodology</button></nav>

   {data&&<p className="view-applied">Displayed interval: <time>{data.period.from.slice(0,10)}</time> to <time>{data.period.to.slice(0,10)}</time> (exclusive), UTC.{Date.parse(data.period.to)>Date.parse(provenance.snapshot.snapshot_at)&&' The interval ends after the snapshot timestamp.'}</p>}
   {tab==='methodology'?<div className="view-methodology">{d.methodology.map(section=><section key={section.title}><h3>{section.title}</h3><p>{section.text}</p></section>)}</div>:data?<div aria-busy={loading}>
    <dl className="view-kpis">{d.kpis.map(metric=><div key={metric.field}><dt>{metric.label}</dt><dd><Scalar row={data.kpis} column={metric}/></dd></div>)}</dl>
    {!advanced&&exactMetrics}
    <section className="view-chart"><h3>{d.chart.title}</h3>{data.daily.length?<div className="view-chart-scroll" tabIndex={0} aria-label="Daily chart, scroll horizontally for more dates"><div className="view-bars">{data.daily.map(point=><div className="view-bar" key={point[d.chart.dateField]} title={point[d.chart.dateField]+': '+format(point[d.chart.valueField],d.chart.valueFormat||'integer')+' deliveries'}><span>{format(point[d.chart.valueField],d.chart.valueFormat||'integer')}</span><div className="view-bar-track"><div style={{height:Number(BigInt(point[d.chart.valueField])*1000n/max)/10+'%'}}/></div><time>{point[d.chart.dateField].slice(5)}</time></div>)}</div></div>:<p>No completed deliveries in this period.</p>}</section>
    <section className="view-table-section"><h3>Deliveries</h3><label className="view-search">Search deliveries<input type="search" value={filters.search} placeholder="Search all rows and details" onChange={e=>setFilters({...filters,search:e.target.value,pageIndex:'0'})}/></label><p className="view-count">{format(table.filtered_total,'integer')} matching rows · {format(table.period_total,'integer')} deliveries in the period. Search affects the table only.</p>
     {table.rows.length?<div className="view-table-scroll" tabIndex={0} aria-label="Delivery table, scroll horizontally for all columns"><table><thead><tr>{d.columns.map((column,i)=><th key={i} scope="col" aria-sort={table.sort_key===column.sortKey?(table.sort_direction==='asc'?'ascending':'descending'):undefined}>{column.sortKey?<button type="button" onClick={()=>setFilters({...filters,sortKey:column.sortKey,sortDirection:filters.sortKey===column.sortKey&&filters.sortDirection==='asc'?'desc':'asc',pageIndex:'0'})}>{column.label}{table.sort_key===column.sortKey&&<small>{table.sort_direction==='asc'?'Ascending':'Descending'}</small>}</button>:column.label}</th>)}<th scope="col">Details</th></tr></thead><tbody>{table.rows.map((row,index)=><Fragment key={index}><tr>{d.columns.map((column,i)=><td key={i}>{advanced&&column.format==='details'?<button type="button" onClick={()=>showDetails(index,i)} aria-label={'Open '+column.label+' for row '+(index+1)}>View breakdown</button>:<Cell row={row} column={column}/>}</td>)}<td><button type="button" aria-expanded={expanded===index} onClick={()=>{if(advanced&&expanded!==index)showDetails(index);else setExpanded(expanded===index?null:index);}}>{expanded===index?'Hide details':'View details'}</button></td></tr>{!advanced&&expanded===index&&<tr><td colSpan={d.columns.length+1}><dl className="view-row-details">{d.rowDetails.map(column=><div key={column.field+'-'+column.label}><dt>{column.label}</dt><dd><Scalar row={row} column={column} exact/></dd></div>)}</dl></td></tr>}</Fragment>)}</tbody></table></div>:<p className="view-empty">{table.period_total==='0'?'No completed deliveries in this period.':table.filtered_total==='0'?'No deliveries match this search.':'This page is outside the result set. Choose First page.'}</p>}
     <div className="view-pagination"><span>Page {table.page_count==='0'?'0':(BigInt(table.page_index)+1n).toString()} of {table.page_count} · 50 rows per page</span><div><button type="button" disabled={loading||table.page_index==='0'} onClick={()=>setFilters({...filters,pageIndex:'0'})}>First page</button><button type="button" disabled={loading||!table.has_previous} onClick={()=>setFilters({...filters,pageIndex:(BigInt(table.page_index)-1n).toString()})}>Previous</button><button type="button" disabled={loading||!table.has_next} onClick={()=>setFilters({...filters,pageIndex:(BigInt(table.page_index)+1n).toString()})}>Next</button></div></div>
    </section>
   </div>:!loading&&<p>No results loaded yet.</p>}
  </>
  {advanced?<details ref={advancedRef} className="view-advanced"><summary>Advanced</summary>{selectedRow&&<section className="view-selected-details"><h3>Selected delivery details</h3><dl className="view-row-details">{d.rowDetails.map(column=><div key={column.field+'-'+column.label}><dt>{column.label}</dt><dd><Scalar row={selectedRow} column={column} exact/></dd></div>)}</dl>{d.columns.map((column,i)=>column.format==='details'&&(detailColumn===null||i===detailColumn)&&<section key={expanded+':'+i}><h3>{column.label}</h3><Cell row={selectedRow} column={column} open/></section>)}</section>}{exactMetrics}{provenanceDetails}{review}{notices}</details>:notices}
 </section>{loading&&<QueryLoadingOverlay/>}</div>;
}

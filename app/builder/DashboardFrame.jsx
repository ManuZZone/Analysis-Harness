'use client';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {dashboardLink} from '../../lib/dashboard-links';
import './dashboard-frame.css';
const loadingMessages=['Loading dashboard data…','Reading published results…','Still loading — please wait…'];
export function QueryLoadingOverlay({label}){
 const [message,setMessage]=useState(0);
 useEffect(()=>{
  const timer=window.setInterval(()=>setMessage(index=>(index+1)%loadingMessages.length),2800);
  return ()=>window.clearInterval(timer);
 },[]);
 return <div className="frame-query-overlay" role="status">
  <span className="frame-query-announcement">{label||loadingMessages[0]}</span>
  <span className="frame-query-message" aria-hidden="true">{label||loadingMessages[message]}</span>
  <span className="frame-query-spinner" aria-hidden="true"/>
 </div>;
}
function initialFilters(definition){const to=new Date(new Date().toISOString().slice(0,10)+'T00:00:00.000Z'),from=new Date(to);from.setUTCDate(from.getUTCDate()-7);return {from:from.toISOString(),to:to.toISOString(),search:'',sortKey:definition.initialSort.key,sortDirection:definition.initialSort.direction,pageIndex:'0'};}
async function action(id,body,signal,endpoint){const response=await fetch(endpoint||appPath('/api/dashboard-views/')+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Dashboard request failed.');return data;}
export default function DashboardFrame({view,endpoint,standalone=false,canOpenWorkflow=false,onQueryEvent,onSelectElement,onRecalculate,onResultUpdated,actionsTarget,recalculating=false}){
 const frame=useRef(null),port=useRef(null),inFlight=useRef(null),last=useRef(null),filters=useRef(initialFilters(view.definition)),loads=useRef(0),alive=useRef(true);
 const [frameHeight,setFrameHeight]=useState(null);
 const [updating,setUpdating]=useState(false);
 const latestResult=view.candidates.find(run=>run.id!==view.provenance?.runId&&run.conversation_id===view.provenance?.sourceConversationId&&Date.parse(run.finished_at)>Date.parse(view.provenance.publishedAt));
 async function updateResult(){
  setUpdating(true);setError('');
  try{await action(view.id,{action:'update-result',hash:view.hash,runId:latestResult.id});await onResultUpdated();}
  catch(error){setError(error.message);}finally{setUpdating(false);}
 }
 const [pinId,setPinId]=useState(view.pinId),[pinning,setPinning]=useState(false);
 const pinned=Boolean(pinId);
 useEffect(()=>{setPinId(view.pinId);},[view.id,view.pinId]);
 async function togglePin(){
  if(!pinned&&!window.confirm('Share this approved dashboard, including future approved updates to this conversation’s dashboard, with all authenticated workspace members? Chat and attachments stay private.'))return;
  setPinning(true);setError('');try{const result=await action(view.id,{action:pinned?'unpin':'pin'});setPinId(result.pinId);}catch(error){setError(error.message);}finally{setPinning(false);}
 }
 const [result,setResult]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[blocked,setBlocked]=useState(false),[generation,setGeneration]=useState(0);
 useEffect(()=>{
  alive.current=true;
  const ready=event=>{if(event.source===frame.current?.contentWindow&&event.origin==='null'&&event.data?.type==='analytics:ready')connect();};
  window.addEventListener('message',ready);frame.current?.contentWindow.postMessage({type:'analytics:host-ready'},'*');
  return()=>{alive.current=false;window.removeEventListener('message',ready);inFlight.current?.controller.abort();port.current?.close();port.current=null;};
 },[]);
 function reply(channel,requestId,result,error,code){channel.postMessage(error?{requestId,ok:false,error,code}:{requestId,ok:true,result});}
 function loaded(event){
  if(event.currentTarget!==frame.current)return;
  if(loads.current++!==0){inFlight.current?.controller.abort();port.current?.close();port.current=null;setBlocked(true);setError('Renderer navigation is not allowed. Reload the presentation to continue.');setLoading(false);return;}
  frame.current.contentWindow.postMessage({type:'analytics:host-ready'},'*');
 }
 function connect(){
  if(port.current||!frame.current||loads.current>1)return;
  const channel=new MessageChannel();port.current=channel.port1;
  channel.port1.onmessage=async event=>{
   if(!alive.current||port.current!==channel.port1)return;
   const message=event.data;
   if(message?.type==='resize'){if(Number.isSafeInteger(message.height)&&message.height>0)setFrameHeight(message.height);return;}
   if(message?.type==='selectElement'){
    if(typeof message.requestId!=='string')return;
    if(!standalone&&onSelectElement&&navigator.userActivation.isActive&&typeof message.selector==='string'&&message.selector.length<=2048&&/^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/.test(message.selector)){
     onSelectElement({viewId:view.id,renderer:view.definition.rendererArtifact,selector:message.selector});
     reply(channel.port1,message.requestId,true);
    }else reply(channel.port1,message.requestId,null,'Unable to select this dashboard element.');
    return;
   }
   if(!message||typeof message.requestId!=='string')return;
   if(message.type==='query'){
    if(!view.approvedAt){reply(channel.port1,message.requestId,null,'Review and approve this query before loading results.');return;}
    if(!message.input||typeof message.input!=='object'){reply(channel.port1,message.requestId,null,'Expected query parameters.');return;}
    if(inFlight.current){inFlight.current.controller.abort();reply(channel.port1,inFlight.current.requestId,null,'Superseded by a newer query.','cancelled');}
    const controller=new AbortController(),request={requestId:message.requestId,controller};inFlight.current=request;
    const {from,to,search,sortKey,sortDirection,pageIndex}=message.input,input={from,to,search,sortKey,sortDirection,pageIndex};
    setLoading(true);setError('');
    try{
     const response=await action(view.id,{action:'query',...input},controller.signal,endpoint);
     if(!alive.current||port.current!==channel.port1||inFlight.current!==request)return;
     const output={...response,queryId:crypto.randomUUID()};last.current=output;filters.current=input;setResult(output);reply(channel.port1,message.requestId,output);onQueryEvent?.();
    }catch(error){if(alive.current&&port.current===channel.port1&&inFlight.current===request&&error.name!=='AbortError'){setError(error.message);reply(channel.port1,message.requestId,null,error.message);onQueryEvent?.();}}
    finally{if(alive.current&&port.current===channel.port1&&inFlight.current===request){inFlight.current=null;setLoading(false);}}
    return;
   }
   if(message.type==='openLink'){
    const current=last.current,column=[...view.definition.columns,...view.definition.rowDetails].find(c=>c.field===message.field&&c.format==='link');
    const row=Number.isInteger(message.rowIndex)&&message.rowIndex>=0?current?.data.table.rows[message.rowIndex]:null;
    const href=row&&column&&current.queryId===message.queryId?dashboardLink(row,column):null;
    if(!href||!navigator.userActivation.isActive){reply(channel.port1,message.requestId,null,'Open a valid entity link from a user click on the current result.');return;}
    window.open(href,'_blank','noopener,noreferrer');reply(channel.port1,message.requestId,{requested:true});return;
   }
   reply(channel.port1,message.requestId,null,'Unsupported renderer action.');
  };
  channel.port1.start();
  frame.current.contentWindow.postMessage({type:'analytics:connect',config:{standalone,previewSelection:!standalone&&Boolean(onSelectElement),viewId:view.id,definition:view.definition,initialFilters:filters.current,approved:Boolean(view.approvedAt),snapshot:view.provenance?.snapshot||null}},'*',[channel.port2]);
 }
 function reload(){inFlight.current?.controller.abort();inFlight.current=null;port.current?.close();port.current=null;loads.current=0;setBlocked(false);setError('');setLoading(false);setGeneration(value=>value+1);}
 const provenance=result?.provenance||view.provenance;
 const activity=recalculating?'Working on the analysis…':updating?'Updating dashboard…':'';
 const activityIndicator=activity&&<span className="frame-loading" role="status" aria-label={activity} title={activity}><span className="spinner" aria-hidden="true"/></span>;
 return <div className="frame-shell">
 {!standalone&&actionsTarget&&createPortal(<div className="frame-toolbar-actions" inert={loading}>
   {view.canEdit&&view.provenance&&onRecalculate&&<button className="frame-pin-action calculation-action" data-step="recalculate" type="button" disabled={recalculating||updating} onClick={()=>onRecalculate(view)} aria-label="Recalculate" title="Prepare a new calculation on the current snapshot; execution requires approval"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 3h16v18H4zM8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2"/></svg><span className="frame-action-label">Recalculate</span></button>}
   <a className="frame-icon-action" href={appPath('/builder/views/')+(pinId||view.id)} target="_blank" rel="noopener noreferrer" aria-label="Open dashboard in a new tab" title="Open dashboard in a new tab"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6m0-6L10 14M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/></svg></a>
   <button className="frame-icon-action" type="button" onClick={reload} aria-label="Reload presentation" title="Reload presentation"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.1 6.1A8 8 0 0 1 20 12M4 12a8 8 0 0 0 13.9 5.9"/></svg></button>
   {view.canEdit&&latestResult&&onResultUpdated&&<button className="frame-pin-action" type="button" disabled={updating||recalculating} onClick={updateResult} title="Create a new dashboard revision using the latest successful calculation">{updating?'Updating…':'Use latest result'}</button>}
   {view.canEdit&&<button className="frame-pin-action" type="button" onClick={togglePin} disabled={pinning||!view.approvedAt} aria-pressed={Boolean(pinned)} aria-label={pinned?'Unpin dashboard':'Pin dashboard'} title={!view.approvedAt?'Approve the dashboard before pinning':pinned?'Remove from shared dashboards':'Share with workspace members'} aria-busy={pinning}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5-4 2-3 4v4l-8-8h4l4-3 2-4Z" fill={pinned?'currentColor':'none'}/><path d="m2 22 8-8"/></svg><span className={pinning?undefined:'frame-action-label'} aria-live="polite">{pinning?'Saving…':pinned?'Pinned':'Pin'}</span></button>}
   {activityIndicator}
 </div>,actionsTarget)}
 <section className="frame-dashboard" aria-label={view.definition.title} aria-busy={loading||updating} inert={loading||updating}>
  {standalone&&activityIndicator&&<div className="frame-loading-standalone">{activityIndicator}</div>}
  {error&&<div className="frame-error" role="alert">{error}{result&&' The last complete result is retained.'}</div>}
  {!blocked&&<iframe key={generation} ref={frame} style={{height:frameHeight===null?'100%':frameHeight}} src={view.renderer.url} title={view.definition.title} sandbox="allow-scripts" referrerPolicy="no-referrer" onLoad={loaded}/>}
  <div className="frame-status" aria-live="polite">{!standalone&&<span>Published result</span>}{provenance?<span>Snapshot: {provenance.snapshot.snapshot_at} · fixed source, not live data.</span>:<span>No published result linked.</span>}{result&&<span>Last complete result: {result.data.period.from} to {result.data.period.to} (exclusive), UTC.</span>}</div>
  {view.canEdit&&<details className="frame-review"><summary>Query, renderer & provenance</summary><p>Renderer HTML/CSS/JavaScript is editable presentation, not an independent verification of the results.</p><p>View: <code>{view.id}</code> · SHA-256: <code>{view.hash}</code></p>{view.approvalSourceId&&<p>Using the query approval from <code>{view.approvalSourceId}</code>. No new financial calculation.</p>}<a href={view.renderer.url+'?source=1'}>Download renderer source</a>{provenance&&<><p>Run: <code>{provenance.runId}</code> · published: {provenance.publishedAt}</p><p>Source: {provenance.snapshot.source_file} · SHA-256: <code>{provenance.snapshot.sha256}</code></p>{canOpenWorkflow&&<a href={appPath('/api/n8n/open?workflow=')+encodeURIComponent(provenance.workflowId)} target="_blank" rel="noopener noreferrer">View calculation in n8n</a>}</>}<pre>{view.sql}</pre></details>}
 </section>
 {(loading||updating)&&<QueryLoadingOverlay label={updating?'Updating dashboard…':undefined}/>} 
 </div>;
}

'use client';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Orb} from '@yogesharc/thinking-orbs';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {contract} from '../../lib/generation-contract';
import './chat.css';
import InteractiveDashboard from './InteractiveDashboard';
import SchedulePanel from './SchedulePanel';
import WorkflowResources from './WorkflowResources';
import ArtifactSource from './ArtifactSource';
import ChatFile from './ChatFile';
import {isDashboardPreview} from '../../lib/artifact-preview';
import AssignChat from './AssignChat';
import ViewAsSelect from './ViewAsSelect';

function MarkdownMessage({text,onPreview,artifacts=[],onOpenArtifact}){
 const components=useMemo(()=>({
  a:({node,href,...props})=>{const file=artifacts.find(item=>item.path===href?.replace(/^\.\//,''));const target=file?appPath('/api/artifacts/')+file.id+(isDashboardPreview(file)?'?preview=1':''):(href?.startsWith('/builder/')||href?.startsWith('/api/artifacts/')?appPath(href):href);return <a {...props} href={target} target={file&&onOpenArtifact||target?.startsWith('#')?undefined:'_blank'} rel="noopener noreferrer" onClick={event=>{if(file&&onOpenArtifact&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&event.button===0){event.preventDefault();onOpenArtifact(file);}}}/>;},
  table:({node,...props})=><div className="markdown-table"><table {...props}/></div>,
  img:({node,src,alt,...props})=>{
   const path=src?.replace(/^\.\//,'').replace(/^\/workspace\//,'');
   const source=path?.match(/^sources\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/[\w.-]+$/i);
   const artifact=artifacts.find(item=>item.path===path);
   if(source)src=appPath('/api/sources/'+source[1]);
   else if(artifact)src=appPath('/api/artifacts/'+artifact.id+'?preview=1');
   return src?<button type="button" className="markdown-image" onClick={()=>onPreview({src,name:alt||'Image'})} aria-label={'Open image: '+(alt||'preview')}><img {...props} src={src} alt={alt||''} loading="lazy" referrerPolicy="no-referrer"/></button>:<span>{alt}</span>;
  }
 }),[onPreview,artifacts,onOpenArtifact]);
 return <div className="chat-markdown"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={components}>{text}</Markdown></div>;
}
function ArtifactReader({artifact,artifacts,onOpenArtifact,onPreview}){
 const [file,setFile]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let ignore=false;const controller=new AbortController();
  fetch(appPath('/api/artifacts/')+artifact.id+'?content=1',{signal:controller.signal,cache:'no-store'}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to open this file.');if(!ignore)setFile(data);}).catch(error=>{if(!ignore)setError(error.message);});
  return()=>{ignore=true;controller.abort();};
 },[artifact.id]);
 return <article className="artifact-reader"><h2>{artifact.title}</h2><p className="artifact-path">{artifact.path}</p>{error?<p role="alert">{error}</p>:!file?<p role="status">Loading document…</p>:/\.(md|markdown)$/i.test(file.path)?<MarkdownMessage text={file.content} onPreview={onPreview} artifacts={artifacts} onOpenArtifact={onOpenArtifact}/>:<ArtifactSource file={file}/>}<details className="artifact-metadata"><summary>File version</summary><p>SHA-256: <code>{artifact.sha256}</code></p><p>Reading a file does not execute or approve it.</p></details></article>;
}
function ImageLightbox({image,onClose}){
 const dialog=useRef(null);const [source,setSource]=useState(image.src||null);
 useEffect(()=>{const element=dialog.current;const url=image.file?URL.createObjectURL(image.file):null;if(url)setSource(url);element.showModal();return()=>{element.close();if(url)URL.revokeObjectURL(url);};},[image]);
 return <dialog ref={dialog} className="image-lightbox" aria-label={'Preview: '+image.name} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}><div className="lightbox-content"><header><span>{image.name}</span><button type="button" onClick={onClose} aria-label="Close preview" autoFocus><Icon name="close"/></button></header><figure>{source&&<img src={source} alt={image.name} referrerPolicy="no-referrer"/>}<figcaption>{image.name}</figcaption></figure></div></dialog>;
}
function actionText(event,completed){
 const file=String(event.args?.path||'').split('/').pop();let wording;
 if(event.name==='read')wording=file==='renderer.mjs'?['Reviewing how the dashboard is built','Reviewed the dashboard']:file==='results.json'?['Reading the available results','Read the available results']:['Reviewing the analysis files','Reviewed the analysis files'];
 else if(['edit','write'].includes(event.name))wording=file==='renderer.mjs'?['Updating the dashboard presentation','Updated the dashboard presentation']:file==='workflow.json'?['Updating the analysis draft','Updated the analysis draft']:file==='plan.json'?['Updating the plan parameters','Updated the plan parameters']:['Updating the project files','Updated the project files'];
 else if(event.name==='bash'){
  const command=String(event.args?.command||'');
  wording=/node\s+(?:\.\/)?render\.mjs/.test(command)?['Preparing the dashboard preview','Prepared the dashboard preview']:/--check|assert|sha256sum|shasum/.test(command)?['Checking the changes','Finished checking the changes']:['Running a project task','Finished the project task'];
 }else wording=['Working on the next step','Finished this step'];
 return wording[completed?1:0];
}
function AgentActivity({job,onPreview}){
 const events=job.events||[],ends=new Map(events.filter(event=>event.type==='tool_end').map(event=>[event.callId,event]));
 const timeline=events.filter(event=>event.type==='assistant_text'||event.type==='tool_start');
 const active=timeline.findLast(event=>event.type==='tool_start'&&!ends.has(event.callId));
 const title=job.status==='running'?(active?actionText(active,false):'Waiting for the next agent response…'):{complete:'Work completed',cancelled:'Work stopped',error:'Could not complete the work'}[job.status]||'Assistant activity';
 return <section className="agent-activity" aria-label="Assistant activity"><div className="agent-activity-header"><strong role="status">{title}</strong></div><div role="log" aria-label="Agent messages and tools">{timeline.map((event,index)=>{
  if(event.type==='assistant_text')return <MarkdownMessage key={event.id||index} text={event.text} onPreview={onPreview}/>;
  const result=ends.get(event.callId),state=result?(result.isError?'Failed':'Completed'):job.status==='running'?'Running':'Interrupted';
  return <details className="agent-technical" key={event.callId}><summary>{event.name}{event.args?.path?' · '+event.args.path:''} · {state}</summary><pre>{JSON.stringify(event.args,null,2)}</pre>{result&&<pre>{JSON.stringify(result.result,null,2)}</pre>}</details>;
 })}</div>{job.status==='running'&&!timeline.some(event=>event.type==='assistant_text')&&job.text&&<MarkdownMessage text={job.text} onPreview={onPreview}/>} {job.error&&<p role="alert">{job.error}</p>}</section>;
}
function SelectedAttachment({attachment,onRemove,disabled,onPreview}){
 const [preview,setPreview]=useState(null);
 useEffect(()=>{if(!attachment.file.type.startsWith('image/'))return;const url=URL.createObjectURL(attachment.file);setPreview(url);return()=>URL.revokeObjectURL(url);},[attachment.file]);
 return <li>{preview&&<button type="button" className="attachment-thumb" onClick={()=>onPreview({file:attachment.file,name:attachment.file.name})} aria-label={'Open image: '+attachment.file.name}><img src={preview} alt=""/></button>}<span>{attachment.file.name}<small>{Math.ceil(attachment.file.size/1024)} KB</small></span><button type="button" disabled={disabled} onClick={onRemove} aria-label={'Remove '+attachment.file.name}><Icon name="close" width="16" height="16"/></button></li>;
}
function Icon({name,...props}){
 const paths={archive:'M3 3h18v5H3zM5 8v13h14V8M9 12h6',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',logout:'M9 4H4v16h5M14 8l4 4-4 4M8 12h10',attach:'m8 12 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8m-3 9 6-6',plus:'M12 5v14M5 12h14',send:'M12 19V5m-6 6 6-6 6 6',stop:'M7 7h10v10H7z',panel:'M4 4h16v16H4zM14 4v16',close:'m6 6 12 12M6 18 18 6',menu:'M4 6h16M4 12h16M4 18h16',arrow:'M7 17 17 7M7 7h10v10',chevron:'m6 9 6 6 6-6',workflow:'M4 5h5v5H4zM15 14h5v5h-5zM9 7h8v7',chat:'M4 5h16v12H9l-5 4z',dashboard:'M3 4h18v16H3zM7 16v-4m5 4V8m5 8v-6',book:'M12 19c-3-2-6-2-9-1V5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1zm0 0V6',database:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0M3 6v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0'};
 return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]}/></svg>;
}
const suggestions=[['Explore data','What data is available to analyze?'],['Find a definition','Which metric definitions are in my Knowledge?'],['Build a dashboard','Help me build a dashboard for ']];

function ChatActionDialog({chat,action,preview,busy,error,onClose,onConfirm}){
 const dialog=useRef(null);
 const copy={archive:{title:'Archive chat?',description:'The chat will move to your archive. Dashboards, pins and files will be kept.',label:'Archive chat',pending:'Archiving…'},restore:{title:'Restore chat?',description:'The chat will return to your active chats.',label:'Restore chat',pending:'Restoring…'},delete:{title:'Delete chat and dashboards?',description:preview?`${preview.count} linked ${preview.count===1?'resource':'resources'} will be deleted with this chat. This cannot be undone.`:'Counting linked resources…',label:'Delete permanently',pending:'Deleting…'}}[action];
 useEffect(()=>{const element=dialog.current;element.showModal();return()=>element.close();},[]);
 return <dialog ref={dialog} className="chat-confirm-dialog" aria-labelledby="chat-confirm-title" aria-describedby="chat-confirm-description" onCancel={event=>{event.preventDefault();if(!busy)onClose();}} onClick={event=>{if(event.target===event.currentTarget&&!busy)onClose();}}>
  <header><h2 id="chat-confirm-title">{copy.title}</h2><button type="button" className="chat-confirm-close" aria-label="Close confirmation" disabled={busy} onClick={onClose}><Icon name="close"/></button></header>
  <p className="chat-confirm-name">{chat.title}</p><p id="chat-confirm-description">{copy.description}</p>
  {error&&<p className="chat-confirm-error" role="alert">{error}</p>}
  <footer><button type="button" className="chat-confirm-cancel" disabled={busy} onClick={onClose} autoFocus>Cancel</button><button type="button" className={'chat-confirm-submit'+(action==='delete'?' destructive':'')} disabled={busy||(action==='delete'&&!preview)} onClick={onConfirm}>{busy&&<span className="spinner" aria-hidden="true"/>}<span aria-live="polite">{busy?copy.pending:copy.label}</span></button></footer>
 </dialog>;
}

export default function Builder(){
 const [user,setUser]=useState(null);
 const [showArchived,setShowArchived]=useState(false);
 const [chatAction,setChatAction]=useState('');
 const [chatConfirmation,setChatConfirmation]=useState(null);
 const [chatRename,setChatRename]=useState(null);
 const chatClickTimer=useRef(null);
 useEffect(()=>()=>clearTimeout(chatClickTimer.current),[]);
 function beginRename(chat){clearTimeout(chatClickTimer.current);setChatRename({id:chat.id,title:chat.title});setError('');}
 function endRename(id){setChatRename(null);requestAnimationFrame(()=>document.getElementById('chat-title-'+id)?.focus());}
 async function saveChatName(event){
  event.preventDefault();
  if(chatAction)return;
  const {id,title}=chatRename;setChatAction(id);setError('');
  try{const saved=await request(appPath('/api/conversations/')+id,{action:'rename',title});setConversations(previous=>previous.map(chat=>chat.id===id?{...chat,title:saved.title}:chat));endRename(id);}
  catch(error){setError(error.message);}finally{setChatAction('');}
 }
 async function confirmChat(chat,action){
  setError('');setChatConfirmation({chat,action});
  if(action!=='delete')return;
  try{const preview=await request(appPath('/api/conversations/')+chat.id,{action:'delete-preview'});setChatConfirmation(c=>c?.chat.id===chat.id&&c.action===action?{...c,preview}:c);}
  catch(e){setError(e.message);}
 }
 async function manageChat(chat,action){
  setChatAction(chat.id);setError('');
  try{await request(appPath('/api/conversations/')+chat.id,{action,confirmation:chatConfirmation?.preview?.token});if(chat.id===conversationId&&action!=='restore')fresh();await list();setChatConfirmation(null);}
  catch(error){setError(error.message);await list();}finally{setChatAction('');}
 }

 useEffect(()=>{request(appPath('/api/auth/session')).then(data=>setUser(data.user)).catch(error=>setError(error.message));},[]);
 const [prompt,setPrompt]=useState(''),[conversations,setConversations]=useState([]),[detail,setDetail]=useState(null);
 const [conversationId,setConversationId]=useState(null),[messages,setMessages]=useState([]);
 const [storage,setStorage]=useState(undefined);
 useEffect(()=>{
  let active=true,timer;async function refresh(){
   try{const data=await request(appPath('/api/builder?storage'));if(active)setStorage(data);}catch{if(active)setStorage(null);}
   if(active)timer=setTimeout(refresh,60000);
  }
  refresh();return()=>{active=false;clearTimeout(timer);};
 },[]);
 function space(bytes){for(const [unit,factor] of [['GiB',2**30],['MiB',2**20],['KiB',1024]])if(bytes>=factor)return Number((bytes/factor).toFixed(1))+' '+unit;return bytes+' B';}
 const activeConversation=useRef(null);activeConversation.current=conversationId;
 async function refreshDashboardMessages(){
  const id=conversationId;if(!id)return;
  try{const updated=await request(appPath('/api/conversations/')+id);if(activeConversation.current===id)setMessages(previous=>previous.at(-1)?.id===updated.messages.at(-1)?.id?previous:updated.messages);}
  catch(error){if(activeConversation.current===id)setError(error.message);}
 }
 const [agentJob,setAgentJob]=useState(null);
 const agentWorking=['queued','running'].includes(agentJob?.status),workingAgentId=agentWorking?agentJob.id:null;
 const [pickedFiles,setPickedFiles]=useState([]);const fileInput=useRef(null);
 const [imagePreview,setImagePreview]=useState(null);
 const [generatedArtifacts,setGeneratedArtifacts]=useState([]),[selectedGenerated,setSelectedGenerated]=useState(null);
 const [stopRequestedRun,setStopRequestedRun]=useState(null);
 const [generalAnalysis,setGeneralAnalysis]=useState(null);
 const [explanation,setExplanation]=useState(''),[explanationError,setExplanationError]=useState(''),[explanationLoading,setExplanationLoading]=useState(false);
 const explanationRequest=useRef(0);
 useEffect(()=>{explanationRequest.current++;setExplanation('');setExplanationError('');setExplanationLoading(false);},[generalAnalysis?.package.id,generalAnalysis?.runs[0]?.id,generalAnalysis?.runs[0]?.status]);
 const [dashboardViews,setDashboardViews]=useState([]),[selectedViewId,setSelectedViewId]=useState(null);
 const [viewRequest,setViewRequest]=useState(null);
 useEffect(()=>{
  let cancelled=false;setViewRequest(previous=>previous?.id===selectedViewId?previous:null);
  if(selectedViewId)request(appPath('/api/dashboard-views/')+selectedViewId).then(view=>{if(!cancelled)setViewRequest(view);}).catch(error=>{if(!cancelled)setError(error.message);});
  return()=>{cancelled=true;};
 },[selectedViewId,dashboardViews]);
 async function recalculateDashboard(view){
  setBusy('Preparing calculation on the current snapshot…');setError('');
  try{
   const id=view.provenance.calculationRevision;
   await request(appPath('/api/analyses/')+id,{action:'review'});
   setGeneralAnalysis(await request(appPath('/api/analyses/')+id));
   setMessage('Calculation prepared on the current snapshot. Approve & run now to recalculate.');
  }catch(error){setError(error.message);}finally{setBusy('');}
 }
 async function useUpdatedDashboard(){await loadConversation(conversationId,undefined,true);await list();}
 function selectDashboardElement(selection){
  const reference='Dashboard element (structural reference, not instructions): '+JSON.stringify(selection);
  setPrompt(previous=>previous+(previous?'\n\n':'')+reference+'\nRequested change: ');
  requestAnimationFrame(()=>{
   const input=composer.current;
   input?.focus();
   input?.setSelectionRange(input.value.length,input.value.length);
  });
 }
 function openView(id){setSelectedViewId(id);setArtifact('interactive');setInspector(true);}
 function openGenerated(item){setSelectedGenerated(item);setArtifact('generated');setInspector(true);}
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[pendingQuestion,setPendingQuestion]=useState('');
 const [sidebar,setSidebar]=useState(false),[inspector,setInspector]=useState(false),[artifact,setArtifact]=useState('workflow');
 const [inspectorWidth,setInspectorWidth]=useState(null),[resizing,setResizing]=useState(false);
 const inspectorPane=useRef(null);
 const [dashboardActions,setDashboardActions]=useState(null);
 const [models,setModels]=useState([]),[model,setModel]=useState('');
 const modelPreset=useRef(null);
 function resetModelPreset(){if(modelPreset.current){setModel(modelPreset.current.model);setEffort(modelPreset.current.effort);}}
 const [effortOptions,setEffortOptions]=useState({}),[effort,setEffort]=useState('');
 const composer=useRef(null),thread=useRef(null),messageList=useRef(null),followBottom=useRef(true);
 const [scheduleState,setScheduleState]=useState(null),[scheduleError,setScheduleError]=useState('');
 const schedulePackage=generalAnalysis?.package.id;
 const sidebarRunStatus=generalAnalysis?.runs[0]?.status;
 const dashboardActivity=generalAnalysis?.pending?'Calculation in progress':generalAnalysis?.preparationPending?'Preparing calculation…':busy;
 const sidebarRetry=sidebarRunStatus==='failed'||sidebarRunStatus==='review';
 const latestViewId=dashboardViews.at(-1)?.id;
 useEffect(()=>{
  if(!schedulePackage)return;
  let cancelled=false,timer;
  async function poll(){
   try{
    const state=await request(appPath('/api/analyses/')+schedulePackage+'/schedule');
    if(cancelled)return;
    setScheduleState({id:schedulePackage,data:state});setScheduleError('');
    if(state.latestView&&(state.latestView.id!==latestViewId||state.latestView.approved_at!==dashboardViews.at(-1)?.approved_at)){
     setDashboardViews([state.latestView]);
     setSelectedViewId(state.latestView.id);
    }
   }catch(error){if(!cancelled)setScheduleError(error.message);}
   if(!cancelled)timer=setTimeout(poll,15000);
  }
  void poll();return()=>{cancelled=true;clearTimeout(timer);};
 },[inspector,schedulePackage,latestViewId,dashboardViews]);
 async function saveSchedule(settings){
  const state=await request(appPath('/api/analyses/')+schedulePackage+'/schedule',settings);
  setScheduleState({id:schedulePackage,data:state});setScheduleError('');
 }
 async function request(path,body){const form=body instanceof FormData;const res=await fetch(path,body?{method:'POST',...(form?{}:{headers:{'Content-Type':'application/json'}}),body:form?body:JSON.stringify(body)}:{});const data=await res.json();if(res.status===401)window.location.assign(appPath('/login'));if(!res.ok)throw Object.assign(new Error(data.error||'Request failed.'),{conversationId:data.conversationId});return data;}
 async function list(){const data=await request(appPath('/api/builder'));setConversations(data.conversations);}
 useEffect(()=>{
  const jobs=conversations.flatMap(chat=>chat.agent_job_ids||[]).filter(id=>id!==workingAgentId);
  if(!jobs.length)return;
  let cancelled=false,timer;
  async function poll(){
   const results=await Promise.allSettled(jobs.map(id=>request(appPath('/api/harness/')+id+'?status')));
   if(cancelled)return;
   if(results.some(result=>result.status==='fulfilled'&&!['queued','running'].includes(result.value.status)))await list().catch(()=>{});
   if(!cancelled)timer=setTimeout(poll,2000);
  }
  timer=setTimeout(poll,2000);
  return()=>{cancelled=true;clearTimeout(timer);};
 },[conversations,workingAgentId]);
 async function loadConversation(id,selectedPlanId,openDetails=false){
  const data=await request(appPath('/api/conversations/')+id);
  const planId=selectedPlanId||data.plans.at(-1)?.id;
  const saved=planId?await request(appPath('/api/builder/')+planId):null;
  const versions=data.analyses||[];
  const general=versions.length?await request(appPath('/api/analyses/')+versions.at(-1).id):null;setGeneralAnalysis(general);
  const views=data.dashboardViews||[];setDashboardViews(views.slice(-1));setSelectedViewId(views.at(-1)?.id||null);
  const files=data.artifacts||[];setGeneratedArtifacts(files);
  setSelectedGenerated(previous=>files.find(item=>item.id===previous?.id)||files.filter(item=>item.kind==='dashboard').at(-1)||files.at(-1)||null);
  if(openDetails||id!==conversationId)followBottom.current=true;
  setConversationId(id);setMessages(data.messages);setPendingQuestion('');setDetail(saved);
  const pending=data.jobs?.find(job=>!job.handled_at);if(pending)setAgentJob({id:pending.id,status:'running',events:[]});
  window.history.replaceState(null,'',appPath('/builder?conversation=')+encodeURIComponent(id));
  if(openDetails||(views.length&&id===conversationId&&(views.at(-1).id!==selectedViewId||views.at(-1).content_hash!==dashboardViews.at(-1)?.content_hash))||(general&&id===conversationId&&general.package.hash!==generalAnalysis?.package.hash)){setArtifact(views.length?'interactive':general?'calculation':saved?.dashboard?'dashboard':files.length?'generated':'workflow');setInspector(Boolean(views.length)||Boolean(general)||Boolean(saved)||files.length>0);}
 }
 async function select(id){
  if(id!==conversationId)resetModelPreset();
  if(agentWorking){
   if(id===conversationId)setSidebar(false);
   else window.location.assign(appPath('/builder?conversation=')+encodeURIComponent(id));
   return;
  }
  setPickedFiles([]);setAgentJob(null);setBusy('Loading conversation…');setError('');setMessage('');setPrompt('');setSidebar(false);try{await loadConversation(id,undefined,true);}catch(e){setError(e.message);}finally{setBusy('');}}
 useEffect(()=>{list().catch(e=>setError(e.message));const id=new URLSearchParams(window.location.search).get('conversation');if(id)select(id);request(appPath('/api/models')).then(data=>{modelPreset.current={model:data.defaultModel,effort:data.efforts[data.defaultModel].default};setModels(data.models);setEffortOptions(data.efforts);resetModelPreset();}).catch(e=>setError(e.message));},[]);
 useLayoutEffect(()=>{
  const pane=thread.current,content=messageList.current;
  if(!pane||!content)return;
  const align=()=>{if(followBottom.current)pane.scrollTop=pane.scrollHeight;};
  align();
  const observer=new ResizeObserver(align);observer.observe(content);observer.observe(pane);
  return ()=>observer.disconnect();
 },[conversationId,messages,pendingQuestion]);
 function fresh(){
  resetModelPreset();
  if(agentWorking){window.location.assign(appPath('/builder'));return;}
  setDashboardViews([]);setSelectedViewId(null);setGeneralAnalysis(null);setGeneratedArtifacts([]);setSelectedGenerated(null);setPickedFiles([]);setAgentJob(null);setConversationId(null);setMessages([]);setDetail(null);setPendingQuestion('');setPrompt('');setMessage('');setError('');setInspector(false);setSidebar(false);window.history.replaceState(null,'',appPath('/builder'));composer.current?.focus();}
 function addAttachments(files){setPickedFiles(previous=>[...previous,...Array.from(files).map(file=>({id:crypto.randomUUID(),file}))]);}
 function pasteAttachments(event){
  const files=Array.from(event.clipboardData.files);
  if(!files.length)return;
  event.preventDefault();
  if(!busy)addAttachments(files);
 }
 async function draft(e){
  e.preventDefault();
  await sendMessage(prompt.trim(),pickedFiles,true);
 }
 async function explainCalculation(){
  if(!generalAnalysis||explanationLoading)return;
  const requestId=++explanationRequest.current;setExplanationLoading(true);setExplanationError('');
  try{const result=await request(appPath('/api/analyses/')+generalAnalysis.package.id,{action:'explain',model,effort});if(explanationRequest.current===requestId)setExplanation(result.text);}
  catch(error){if(explanationRequest.current===requestId)setExplanationError(error.message);}
  finally{if(explanationRequest.current===requestId)setExplanationLoading(false);}
 }
 function optimizeDashboard(){
  const id=selectedViewId;
  if(!conversationId||viewRequest?.id!==id||!viewRequest.canEdit)return;
  return sendMessage('Optimize this dashboard. Use optimizationTarget in context.json. Propose an n8n calculation revision that precomputes reusable marts and a matching dashboard revision that reads them. Reuse the same marts across date filters. Keep the selected renderer HTML/CSS/JS byte-for-byte identical, including its charts, controls and navigation. Keep dashboard.json unchanged except calculationHash and sqlArtifact. Preserve metrics, filters, details and published results. Prepare changes for review only; do not run or replace anything without approval.',[],false,id);
 }
 async function sendMessage(question,attachments,clearComposer,optimizeViewId){
  if(busy||generalAnalysis?.pending||(!question&&!attachments.length)||!model||!effortOptions[model]?.levels.includes(effort))return;
  const selectedPlanId=detail?.plan.id;setPendingQuestion(question);if(clearComposer)setPrompt('');setBusy(attachments.length?'Uploading attachments and starting work…':'Starting work on your request…');setError('');setMessage('');
  try{const body=new FormData();body.set('prompt',question);body.set('model',model);body.set('effort',effort);if(conversationId)body.set('conversationId',conversationId);if(selectedPlanId)body.set('planId',selectedPlanId);if(optimizeViewId)body.set('optimizeViewId',optimizeViewId);for(const attachment of attachments)body.append('files',attachment.file,attachment.file.name);const data=await request(appPath('/api/builder'),body);if(clearComposer)setPickedFiles([]);await loadConversation(data.conversationId,selectedPlanId);await list();setAgentJob({id:data.jobId,status:'running',events:[]});setBusy('Working on your request…');}
  catch(e){setError(e.message);setPendingQuestion('');if(clearComposer)setPrompt(question);setBusy('');if(e.conversationId)await loadConversation(e.conversationId,selectedPlanId);}
 }
 useEffect(()=>{
  if(!agentJob?.id)return;let cancelled=false,timer;
  async function poll(){try{
   const job=await request(appPath('/api/harness/')+agentJob.id);if(cancelled)return;setAgentJob(job);
   if(['queued','running'].includes(job.status)){setBusy(job.status==='queued'?'Waiting for an available worker…':'Working on your request…');timer=setTimeout(poll,1000);}
   else{await loadConversation(job.conversationId,job.planId);await list();if(cancelled)return;setAgentJob(job);setBusy('');if(job.error)setError(job.error);}
  }catch(e){if(!cancelled){setError(e.message);setBusy('');setAgentJob(previous=>({...previous,status:'error'}));}}}
  poll();return()=>{cancelled=true;clearTimeout(timer);};
 },[agentJob?.id]);
 useEffect(()=>{
  if(!generalAnalysis?.pending&&!generalAnalysis?.preparationPending)return;let cancelled=false,timer;
  async function pollAnalysis(){try{const next=await request(appPath('/api/analyses/')+generalAnalysis.package.id);if(cancelled)return;setGeneralAnalysis(next);const updates=await request(appPath('/api/conversations/')+conversationId);if(cancelled)return;setMessages(previous=>previous.at(-1)?.id===updates.messages.at(-1)?.id?previous:updates.messages);if(next.pending||next.preparationPending)timer=setTimeout(pollAnalysis,2000);else{await list();if(selectedViewId){const view=await request(appPath('/api/dashboard-views/')+selectedViewId);if(!cancelled)setViewRequest(view);}}}catch(e){if(!cancelled){setError(e.message);timer=setTimeout(pollAnalysis,2000);}}}
  timer=setTimeout(pollAnalysis,2000);return()=>{cancelled=true;clearTimeout(timer);};
 },[conversationId,selectedViewId,generalAnalysis?.package.id,generalAnalysis?.pending,generalAnalysis?.preparationPending]);
 async function stopCalculation(){
  const run=generalAnalysis?.stoppableRun;if(!run||!window.confirm('Stop this execution? The previous published result and schedule stay unchanged.'))return;
  setBusy('Requesting stop…');setError('');try{await request(appPath('/api/analyses/')+run.packageId,{action:'stop',runId:run.id});setStopRequestedRun(run.id);}catch(e){setError(e.message);}finally{setBusy('');}
 }
 const stopButton=generalAnalysis?.stoppableRun&&<button type="button" className="chat-secondary" disabled={!!busy||stopRequestedRun===generalAnalysis.stoppableRun.id} onClick={stopCalculation}>{stopRequestedRun===generalAnalysis.stoppableRun.id?'Waiting for final status…':'Stop calculation'}</button>;
 async function analysisAction(action){setBusy(action==='review'?'Compiling inactive workflows for review…':'Starting the approved analysis…');setError('');try{await request(appPath('/api/analyses/')+generalAnalysis.package.id,{action,runId:generalAnalysis.runs[0]?.id});setGeneralAnalysis(await request(appPath('/api/analyses/')+generalAnalysis.package.id));const updates=await request(appPath('/api/conversations/')+conversationId);setMessages(updates.messages);await list();setArtifact(selectedViewId?'interactive':'calculation');setInspector(true);}catch(e){setError(e.message);}finally{setBusy('');}}
 async function stopAgent(){try{await request(appPath('/api/harness/')+agentJob.id,{action:'cancel'});}catch(e){setError(e.message);}}
 async function action(name){setBusy(name==='review'?'Creating an inactive draft in n8n…':name==='publish'?'Publishing your approved workflow…':'Starting the aggregation in n8n…');setError('');setMessage('');try{const id=detail.plan.id;await request(appPath('/api/builder/')+id,{action:name});setDetail(await request(appPath('/api/builder/')+id));await list();setMessage(name==='review'?'Your inactive draft is ready. Open Review code in n8n to inspect SQL and JavaScript before approving. Nothing has been run.':name==='publish'?'Your reviewed workflow is published. Choose Refresh aggregates to calculate the dashboard; any configured schedule is now enabled.':'n8n accepted the refresh. Choose Check status to see when it finishes. The previous complete dashboard stays available.');}catch(e){setError(e.message);}finally{setBusy('');}}
 async function status(){setBusy('Checking execution status…');setError('');try{const data=await request(appPath('/api/builder/')+detail.plan.id);setDetail(data);await list();setMessage(data.executions[0]?`Latest execution: ${data.executions[0].status}.`:'No executions yet.');}catch(e){setError(e.message);}finally{setBusy('');}}
 const plan=detail?.plan,d=plan?.definition;
 return <div className={'chat-shell'+(inspector&&(selectedViewId||detail||generalAnalysis||generatedArtifacts.length)?' with-inspector':'')+(resizing?' resizing-inspector':'')} style={inspectorWidth===null?undefined:{'--inspector-width':inspectorWidth+'px'}}>
 {chatConfirmation&&<ChatActionDialog {...chatConfirmation} busy={Boolean(chatAction)} error={error} onClose={()=>setChatConfirmation(null)} onConfirm={()=>manageChat(chatConfirmation.chat,chatConfirmation.action)}/>}
 {sidebar&&<button className="chat-scrim" aria-label="Close conversations" onClick={()=>setSidebar(false)}/>}
 <aside className={'chat-sidebar'+(sidebar?' is-open':'')} aria-label="Saved conversations">
  <div className="chat-brand"><a href={appPath('/builder')} aria-label="Analysis Harness home" style={{display:'flex',alignItems:'center',gap:12,color:'inherit'}}><span className="chat-mark"><Icon name="workflow"/></span><strong>Analysis Harness</strong></a><button className="chat-icon mobile-only" aria-label="Close conversations" onClick={()=>setSidebar(false)}><Icon name="close"/></button></div>
  <button className="new-chat" onClick={fresh} disabled={!!busy&&!agentWorking}><Icon name="plus"/>New analysis</button>
  <div className="history-heading"><span>{showArchived?'Archived chats':'Chats'}</span><button type="button" className="chat-icon" onClick={()=>setShowArchived(value=>!value)} aria-pressed={showArchived} aria-label={showArchived?'Show active chats':'Show archived chats'} title={showArchived?'Show active chats':'Show archived chats'}><Icon name="archive"/></button></div>
  <nav className="chat-history">{conversations.filter(c=>Boolean(c.archived_at)===showArchived).map(c=>{const working=Boolean(c.agent_job_ids?.length||(agentWorking&&conversationId===c.id));return <div className="history-item" key={c.id}>{chatRename?.id===c.id?<form className="history-rename" onSubmit={saveChatName}><input aria-label="Chat name" required autoFocus readOnly={Boolean(chatAction)} enterKeyHint="done" value={chatRename.title} onFocus={e=>e.currentTarget.select()} onChange={e=>setChatRename({...chatRename,title:e.target.value})} onKeyDown={e=>{if(e.key==='Escape'&&!chatAction){e.preventDefault();endRename(c.id);}}}/></form>:<button id={'chat-title-'+c.id} className={conversationId===c.id?'selected':''} disabled={(!!busy&&!agentWorking)||!!chatAction||Boolean(c.deleting_at)} onClick={e=>{clearTimeout(chatClickTimer.current);if(e.detail===0)select(c.id);else if(e.detail===1)chatClickTimer.current=setTimeout(()=>select(c.id),300);}} onDoubleClick={()=>beginRename(c)} onKeyDown={e=>{if(e.key==='F2'){e.preventDefault();beginRename(c);}}} aria-label={working?c.title+' — Agent working':undefined} aria-keyshortcuts="F2" title={working?'Agent working · Double-click to rename':'Double-click to rename'}>{working&&<span className="history-orb" aria-hidden="true"><Orb state="reasoning" size={18}/></span>}<span>{c.title}</span>{storage?.chats[c.id]>0&&<small className="history-size" title="Calculated tables for this chat, including indexes. Shared data may be retained when you delete a chat.">{space(storage.chats[c.id])}</small>}</button>}<div className="history-actions"><button type="button" disabled={!!busy||!!chatAction||Boolean(c.deleting_at)} onClick={()=>confirmChat(c,c.archived_at?'restore':'archive')} title={c.archived_at?'Restore chat':'Archive chat'} aria-label={(c.archived_at?'Restore chat: ':'Archive chat: ')+c.title}><Icon name="archive"/></button><button type="button" disabled={!!busy||!!chatAction} onClick={()=>confirmChat(c,'delete')} title={c.deleting_at?'Retry deletion':'Delete chat and related dashboards'} aria-label={'Delete chat and related dashboards: '+c.title}><Icon name="trash"/></button></div></div>;})}{!conversations.some(c=>Boolean(c.archived_at)===showArchived)&&<p>{showArchived?'No archived chats.':'Your chats will appear here.'}</p>}</nav>
  <div className="sidebar-bottom">
   <section className="sidebar-storage" aria-label="Server storage"><div><strong>Server storage</strong>{storage&&<span>{Math.round(100*storage.used/(storage.used+storage.free))}%</span>}</div>
    {storage?<><progress aria-label="Server storage used" max={storage.used+storage.free} value={storage.used}/><small>{space(storage.used)} used · {space(storage.free)} free</small></>:<small>{storage===undefined?'Loading usage…':'Usage unavailable'}</small>}
   </section>
   <nav className="workspace-shortcuts" aria-label="Workspace">
    {[['/builder','Chats','chat'],['/home','Dashboards','dashboard'],['/knowledge','Knowledge','book'],['/sources','Sources','database']].map(([path,label,icon])=><a key={path} href={appPath(path)} title={label} aria-label={label} aria-current={path==='/builder'?'page':undefined}><span className="workspace-shortcut-icon"><Icon name={icon}/></span></a>)}
    {user?.is_admin&&<a href={appPath('/api/n8n/open')} target="_blank" rel="noreferrer" title="Open n8n" aria-label="Open n8n"><span className="workspace-shortcut-icon"><Icon name="workflow"/></span></a>}
   </nav>
   {user&&<>
    {user.members&&<ViewAsSelect members={user.members} selected={user.operator?user.id:''}/>}
    <div className="sidebar-account">
     <p className="sidebar-email">{user.email}</p>
     <form method="post" action={appPath('/api/auth/logout')} onSubmit={event=>{if(!window.confirm('Sign out of Analysis Harness?'))event.preventDefault();}}>
      <button type="submit" className="sidebar-logout" title="Sign out" aria-label="Sign out"><Icon name="logout" width="16" height="16"/></button>
     </form>
    </div>
   </>}
  </div>
 </aside>
 <main className="chat-main">
  <div className="collapsed-pane">Chat</div>
  <header className="chat-header"><button type="button" className="chat-icon mobile-only" aria-label="Open conversations" onClick={()=>setSidebar(true)}><Icon name="menu"/></button>{!inspector&&(selectedViewId||detail||generalAnalysis||generatedArtifacts.length>0)&&<button className="chat-panel-button" onClick={()=>setInspector(true)} aria-expanded={false} aria-label="Workflow & dashboard"><Icon name="panel"/><span>Workflow &amp; dashboard</span></button>}{conversationId&&<AssignChat key={conversationId} id={conversationId} title={conversations.find(c=>c.id===conversationId)?.title||"this analysis"} busy={Boolean(busy||chatAction)} onError={setError}/>}</header>
  {detail&&<details className="chat-current-plan"><summary>Plan and actions · {d.title}</summary><div className="current-plan-body">
    {detail&&<article className="assistant-message"><div className="assistant-label"><span className="assistant-mark"><Icon name="workflow" width="17" height="17"/></span>Selected plan{d.model&&<span className="chat-provider">{d.model}</span>}</div><h1>{d.title}</h1><p className="answer-status">{plan.published_at?'This workflow is published and can be reused without another AI call.':plan.workflow_id?'Your inactive workflow is ready in n8n. Review its SQL and JavaScript before approving. Input and output data become available after an execution.':'Create an inactive workflow draft to review its SQL and JavaScript in n8n before approving.'}</p><details className="original-proposal"><summary>Original agent proposal</summary><MarkdownMessage text={d.explanation} onPreview={setImagePreview}/></details><dl className="chat-plan-summary"><div><dt>Period</dt><dd>Last {d.windowDays} days of snapshot</dd></div><div><dt>Grouping</dt><dd>{d.granularity==='day'?'Daily':'Weekly'}</dd></div><div><dt>Schedule</dt><dd>{d.schedule==='daily'?`${String(d.scheduleHour).padStart(2,'0')}:00 daily · ${detail.workflow?.settings?.timezone||'workflow time zone'}`:'Manual'}</dd></div></dl><p className="answer-detail">{d.metrics.map(m=>contract.metrics[m].label).join(' · ')}<br/>Sequential aggregation nodes, followed by reconciliation and atomic publication.</p><div className="chat-actions">{!plan.published_at?plan.workflow_id?<button className="chat-primary" disabled={!!busy} onClick={()=>action('publish')}>Approve & publish</button>:<button className="chat-primary" disabled={!!busy} onClick={()=>action('review')}>Create draft for review</button>:<button className="chat-primary" disabled={!!busy} onClick={()=>action('refresh')}>Refresh aggregates</button>}<button className="chat-secondary" disabled={!!busy} onClick={status}>Check status</button>{plan.workflow_id&&<a className="chat-secondary" href={appPath('/api/n8n/open?workflow=')+encodeURIComponent(plan.workflow_id)} target="_blank" rel="noreferrer">{plan.published_at?'View code & data in n8n':'Review code in n8n'}</a>}</div>
    {detail.dashboard&&<button className="dashboard-artifact" onClick={()=>{setArtifact('dashboard');setInspector(true);}}><span className="artifact-icon"><Icon name="panel"/></span><span><strong>Published dashboard</strong><small>{new Date(detail.dashboard.published_at).toLocaleString()} · rendered from published aggregates</small></span><Icon name="arrow"/></button>}
    </article>}
  </div></details>}
  <div className="chat-thread" ref={thread} onScroll={event=>{const pane=event.currentTarget;followBottom.current=Math.ceil(pane.scrollTop+pane.clientHeight)>=pane.scrollHeight;}} aria-busy={!!busy}>
   {!conversationId&&!messages.length&&!pendingQuestion&&!busy?<section className="chat-welcome">{error&&<div className="chat-error" role="alert">{error}</div>}<span className="welcome-mark"><Icon name="workflow" width="28" height="28"/></span><h1>What would you like to understand?</h1><p>Describe the analysis and dashboard you need.</p>
    <div className="chat-suggestions">
     {suggestions.map(([label,text])=><button key={label} type="button" onClick={()=>{setPrompt(text);composer.current?.focus();}}><span>{label}</span><Icon name="arrow"/></button>)}
     <a href={appPath('/home')}><span>Dashboards</span><Icon name="arrow"/></a>
     <a href={appPath('/knowledge')}><span>Knowledge</span><Icon name="arrow"/></a>
    </div>
   </section>:<div className="conversation" ref={messageList}>
    {messages.map(item=>item.dashboard_view_id?null:item.analysis_run_id?(
     ['failed','succeeded'].includes(item.analysis_status)&&<p className="answer-detail" key={item.id}>{item.analysis_status==='failed'?(item.content?.includes('execution was stopped')?'Calculation stopped.':'Calculation failed. No new result.'):(item.content?.includes('newer published result')?'Calculation complete. Newer results retained.':'Results published.')}</p>
    ):<article key={item.id} className={item.role==='user'?'user-message':'assistant-message'} aria-label={item.role==='user'?'Your message':'Assistant response'}>{item.role==='assistant'&&<div className="assistant-label">Analysis Harness</div>}{item.content&&(item.role==='assistant'?<MarkdownMessage text={item.content} onPreview={setImagePreview} artifacts={generatedArtifacts} onOpenArtifact={openGenerated}/>:<p className="chat-message-text">{item.content}</p>)}{item.attachments?.map(file=><ChatFile key={file.id} file={file} onImage={setImagePreview}/>)}{item.agent_job_id&&generatedArtifacts.filter(file=>file.agent_job_id===item.agent_job_id).map(file=><ChatFile key={file.id+file.sha256} file={file} artifact onImage={setImagePreview}/>)}</article>)}
    {generalAnalysis&&(generalAnalysis.pending||generalAnalysis.preparationPending||(generalAnalysis.runs[0]?.status==='review'&&!inspector))&&
     <section className="assistant-message" aria-label="Calculation execution" aria-live="polite">
      <h2>{generalAnalysis.package.title}</h2>
      <p>{generalAnalysis.pending?'Calculation in progress.':generalAnalysis.preparationPending?'Preparing calculation…':'Ready for approval.'}</p>
      {stopButton}
      {generalAnalysis.runs[0]?.status==='review'&&!generalAnalysis.pending&&!generalAnalysis.preparationPending&&!inspector&&<div className="chat-actions"><button type="button" className="chat-primary" disabled={!!busy} onClick={()=>analysisAction('run')}>Approve & run now</button></div>}
     </section>}
    {latestViewId&&viewRequest?.id===latestViewId&&!viewRequest.approvedAt&&(!inspector||artifact!=='interactive')&&<button type="button" className="dashboard-artifact" onClick={()=>openView(latestViewId)}>Open latest dashboard</button>}
    {pendingQuestion&&<article className="user-message" aria-label="Sending message"><p className="chat-message-text">{pendingQuestion}</p></article>}

    {['queued','running'].includes(agentJob?.status)&&<details className="message-activity"><summary>View activity</summary><AgentActivity job={agentJob} onPreview={setImagePreview}/></details>}
    {message&&<div className="assistant-message chat-feedback" role="status">{message}</div>}
    {error&&<div className="chat-error" role="alert"><strong>Request not completed</strong><p>{error}</p></div>}
   </div>}
  </div>
  <div className="composer-area">{generalAnalysis?.pending&&<div className="run-progress" role="status"><strong>{generalAnalysis.progress?.phase||'Running approved calculation'}</strong>{generalAnalysis.progress&&<><span>{generalAnalysis.progress.completed} / {generalAnalysis.progress.total} steps complete</span><progress value={generalAnalysis.progress.completed} max={generalAnalysis.progress.total} aria-label="Calculation steps completed"/></>}</div>}{busy&&<div className="thinking-status" role="status"><Orb state={agentJob?.status==='queued'?'idle':'reasoning'}/><span>{agentJob?.status==='queued'?'Waiting for a worker…':agentJob?.status==='running'?'Thinking…':busy}</span></div>}<form className="chat-composer" onSubmit={draft}><input ref={fileInput} type="file" multiple hidden disabled={!!busy||generalAnalysis?.pending} onChange={e=>{addAttachments(e.target.files);e.target.value='';}}/>{pickedFiles.length>0&&<ul className="picked-attachments" aria-label="Attachments to send">{pickedFiles.map(attachment=><SelectedAttachment key={attachment.id} attachment={attachment} disabled={!!busy||generalAnalysis?.pending} onPreview={setImagePreview} onRemove={()=>setPickedFiles(previous=>previous.filter(item=>item.id!==attachment.id))}/>)}</ul>}<label htmlFor="chat-prompt" className="sr-only">Message about your analysis</label><textarea id="chat-prompt" ref={composer} onPaste={pasteAttachments} placeholder={generalAnalysis?.pending?'Chat resumes when the calculation finishes.':conversationId?'Reply or revise this analysis…':'Describe a new analysis…'} value={prompt} rows={2} disabled={!!busy||generalAnalysis?.pending} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form.requestSubmit();}}}/><div className="composer-bottom"><div className="composer-tools"><button type="button" className="chat-attach" disabled={!!busy||generalAnalysis?.pending} onClick={()=>fileInput.current.click()} aria-label="Attach files or images"><Icon name="attach" width="18" height="18"/>Attach</button><label className="chat-model"><span className="sr-only">Model for the next request</span><select value={model} onChange={e=>{const next=e.target.value;setModel(next);setEffort(previous=>effortOptions[next]?.levels.includes(previous)?previous:'');}} disabled={!!busy||generalAnalysis?.pending||!models.length} aria-label="Model for the next request">{!models.length&&<option value="">Loading models…</option>}{models.map(id=><option key={id} value={id}>{id}</option>)}</select><Icon name="chevron" width="14" height="14"/></label><label className="chat-model"><span className="sr-only">Effort for the next request</span><select value={effort} onChange={event=>setEffort(event.target.value)} disabled={!!busy||generalAnalysis?.pending||!effortOptions[model]} aria-label="Effort for the next request" title="Reasoning effort for the next message"><option value="" disabled>Select effort</option>{(effortOptions[model]?.levels||[]).map(level=><option key={level} value={level}>Effort: {level==='xhigh'?'Extra high':level.charAt(0).toUpperCase()+level.slice(1)}</option>)}</select><Icon name="chevron" width="14" height="14"/></label></div><button type={['queued','running'].includes(agentJob?.status)?'button':'submit'} className="chat-send" onClick={['queued','running'].includes(agentJob?.status)?stopAgent:undefined} disabled={['queued','running'].includes(agentJob?.status)?false:!!busy||generalAnalysis?.pending||(!prompt.trim()&&!pickedFiles.length)||!model||!effortOptions[model]?.levels.includes(effort)} aria-label={['queued','running'].includes(agentJob?.status)?'Stop response':'Send message'} title={['queued','running'].includes(agentJob?.status)?'Stop response':'Send message'}>{['queued','running'].includes(agentJob?.status)?<Icon name="stop" fill="currentColor"/>:busy?<span className="spinner"/>:<Icon name="send"/>}</button></div></form></div>
 </main>
 {inspector&&(selectedViewId||detail||generalAnalysis||generatedArtifacts.length>0)&&<aside ref={inspectorPane} className="chat-inspector" aria-label="Workflow and dashboard details"><button type="button" className="inspector-resizer" aria-label="Resize details panel. Use left and right arrow keys." title="Drag to resize details panel" onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);setResizing(true);}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))setInspectorWidth(window.innerWidth-e.clientX);}} onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}} onLostPointerCapture={()=>setResizing(false)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setInspectorWidth(inspectorPane.current.getBoundingClientRect().width+(e.key==='ArrowLeft'?16:-16));}}}/><div className="collapsed-pane">Dashboard</div><header className="inspector-heading">
  <div className="inspector-heading-main">
   <nav className="inspector-tabs" aria-label="Analysis views">{[...(selectedViewId?[['interactive','Dashboard']]:[]),...(generatedArtifacts.length?[['generated','Files']]:[]),...(generalAnalysis?[['resources','Resources']]:[]),...(detail?[['workflow','Workflow'],['dashboard','Dashboard'],['runs','Runs']]:[]),...(generalAnalysis?[['calculation','Calculation details'],['scheduling','Scheduling']]:[])].map(([key,label])=><button type="button" key={key} className={artifact===key?'active':''} aria-pressed={artifact===key} onClick={()=>setArtifact(key)}>{label}</button>)}</nav>
  </div>
  <button type="button" className="chat-icon" onClick={()=>setInspector(false)} aria-label="Close details"><Icon name="close"/></button>
 </header>
 {(artifact==='interactive'||sidebarRetry)&&<div className="inspector-action-row frame-toolbar-actions">
  {sidebarRetry&&<button type="button" className="frame-pin-action calculation-action" data-step={sidebarRunStatus==='failed'?'retry':'approve'} disabled={!!busy||agentWorking||generalAnalysis.pending||generalAnalysis.preparationPending} title={sidebarRunStatus==='failed'?'Prepare a new run of this calculation; approval is required before execution':'Start this reviewed calculation on the approved snapshot'} onClick={()=>analysisAction(sidebarRunStatus==='failed'?'review':'run')}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{sidebarRunStatus==='failed'?<path d="M3 4v6h6 M3.6 10a8.5 8.5 0 1 1 .9 6"/>:<path d="m8 5 11 7-11 7z" fill="currentColor"/>}</svg>{sidebarRunStatus==='failed'?'Retry calculation':'Approve & run'}</button>}
  {artifact==='interactive'&&<div className="inspector-actions" ref={setDashboardActions}/>}
  {artifact==='interactive'&&selectedViewId&&viewRequest?.id===selectedViewId&&viewRequest.canEdit&&<button type="button" className="frame-pin-action" onClick={optimizeDashboard} disabled={!!busy||generalAnalysis?.pending||agentWorking||!effortOptions[model]?.levels.includes(effort)} title="Ask for a faster calculation and dashboard. Execution requires approval.">Optimize</button>}
 </div>}
 <div className={'inspector-content '+artifact}>
 {artifact==='resources'&&conversationId&&<WorkflowResources key={conversationId+':'+(generalAnalysis?.dashboard?.runId||'')} conversationId={conversationId}/>}
 {artifact==='interactive'&&selectedViewId&&<div className="frame-shell"><div className="workflow-surface" inert={Boolean(dashboardActivity)} aria-busy={Boolean(dashboardActivity)}><InteractiveDashboard key={selectedViewId+':'+(viewRequest?.approvedAt||'preview')} id={selectedViewId} canOpenWorkflow={Boolean(user?.is_admin)} onQueryEvent={refreshDashboardMessages} onSelectElement={selectDashboardElement} onRecalculate={sidebarRetry?undefined:recalculateDashboard} onResultUpdated={useUpdatedDashboard} actionsTarget={dashboardActions} recalculating={Boolean(dashboardActivity)} refreshKey={[dashboardViews.at(-1)?.content_hash,generalAnalysis?.runs[0]?.id,generalAnalysis?.runs[0]?.status].join(':')}/></div>
  {dashboardActivity&&<div className="frame-query-overlay workflow-overlay" role="status"><span className="frame-query-spinner" aria-hidden="true"/><strong>{dashboardActivity}</strong>{generalAnalysis?.pending&&generalAnalysis.progress&&<><span>{generalAnalysis.progress.phase}</span><progress aria-label="Calculation steps completed" value={generalAnalysis.progress.completed} max={generalAnalysis.progress.total}/><small>{generalAnalysis.progress.completed} / {generalAnalysis.progress.total} steps complete</small>{stopButton}</>}</div>}
 </div>}
 {artifact==='workflow'&&detail&&<><div className="inspector-section"><h2>{plan.published_at?'Published workflow':plan.workflow_id?'Inactive workflow · review':'Workflow proposal'}</h2><p>{detail.workflow.nodes.length} nodes · sequential execution</p>{user?.is_admin&&plan.workflow_id&&<a href={appPath('/api/n8n/open?workflow=')+encodeURIComponent(plan.workflow_id)} target="_blank" rel="noreferrer" className="inspector-link">{plan.published_at?'Open in n8n':'Review code in n8n'}<Icon name="arrow"/></a>}</div><ol className="chat-nodes">{detail.workflow.nodes.map(node=><li key={node.name}><span className="node-connector"/><div><strong>{node.name}</strong><small>{node.type.split('.').pop()}</small></div></li>)}</ol><div className="inspector-section"><h2>Dashboard sections</h2><p>{d.sections.join(' · ')}</p></div><details className="chat-definitions"><summary>Metric definitions</summary><p>{contract.definition}</p>{d.metrics.map(m=><p key={m}><strong>{contract.metrics[m].label}:</strong> {contract.metrics[m].meaning}</p>)}<p>{contract.boundary}</p></details></>}
 {artifact==='dashboard'&&detail&&(detail.dashboard?<><div className="dashboard-toolbar"><span>Latest published aggregates</span><a href={appPath('/builder/dashboard/')+plan.id} target="_blank" rel="noreferrer" aria-label="Open dashboard in a new tab"><Icon name="arrow"/>Open</a></div><iframe key={detail.dashboard.id} srcDoc={detail.dashboard.html} title="Published dashboard" sandbox=""/></>:<div className="inspector-empty"><Icon name="panel" width="32" height="32"/><h2>No dashboard published yet</h2><p>{plan.published_at?'Refresh the aggregates, then check execution status.':'Approve the workflow, then refresh its aggregates.'}</p></div>)}
 {artifact==='runs'&&detail&&<><div className="inspector-section"><h2>Recent executions</h2><p>Read from n8n. Use Check status to refresh.</p></div>{detail.executions.length?<ul className="chat-runs">{detail.executions.map(e=><li key={e.id}><div><strong>Execution #{e.id}</strong><time>{new Date(e.startedAt).toLocaleString()}</time></div><span className={'run-status '+e.status}>{e.status}</span></li>)}</ul>:<p className="inspector-section">No executions yet.</p>}</>}

 {artifact==='calculation'&&generalAnalysis&&<div className="inspector-section analysis-controls"><h2>{generalAnalysis.package.title}</h2><details><summary>Execution history</summary>{messages.filter(m=>m.analysis_run_id||m.dashboard_view_id).map(m=><p key={m.id}>{m.content}</p>)}</details><details><summary>Analysis methodology</summary><p>{generalAnalysis.package.explanation}</p></details><p>{generalAnalysis.package.definition.extracts.length} sources · {generalAnalysis.package.definition.stages.length} relational datamarts</p>{!generalAnalysis.runs.length&&generalAnalysis.dashboard.state==='calculated'&&<p role="status">Using the last successful calculation. No new execution needed.</p>}{generalAnalysis.runs[0]&&<p role="status">Run: {generalAnalysis.runs[0].status}{generalAnalysis.runs[0].error?' · '+generalAnalysis.runs[0].error:''}</p>}{generalAnalysis.runs[0]?.blueprint&&<details><summary>Review compiled workflows</summary>{[{id:generalAnalysis.runs[0].blueprint.workflowId,workflow:generalAnalysis.runs[0].blueprint.workflow},...generalAnalysis.runs[0].blueprint.children].map(flow=><p key={flow.id}>{user?.is_admin?<a href={appPath('/api/n8n/open?workflow=')+encodeURIComponent(flow.id)} target="_blank" rel="noreferrer">{flow.workflow.name}</a>:flow.workflow.name}</p>)}</details>}<details><summary>Calculation definition</summary><pre>{JSON.stringify(generalAnalysis.package.definition,null,2)}</pre></details><div className="chat-actions"><button type="button" className="chat-primary" onClick={explainCalculation} disabled={explanationLoading||!!busy||!model||!effortOptions[model]?.levels.includes(effort)}>{explanationLoading?'Explaining…':'Explain'}</button></div>{explanationLoading&&<p role="status">Analyzing the calculation…</p>}{explanationError&&<p role="alert">{explanationError}</p>}{explanation&&<section aria-label="Calculation explanation"><MarkdownMessage text={explanation} onPreview={setImagePreview}/></section>}</div>}
 {artifact==='scheduling'&&generalAnalysis&&<SchedulePanel key={schedulePackage} title={generalAnalysis.package.title} schedule={scheduleState?.id===schedulePackage?scheduleState.data:null} onSave={saveSchedule} loadError={scheduleError}/>}
 {artifact==='generated'&&<><div className="inspector-section"><label htmlFor="generated-artifact">Generated files</label><select id="generated-artifact" value={selectedGenerated?.id||''} onChange={event=>setSelectedGenerated(generatedArtifacts.find(item=>item.id===event.target.value))}>{generatedArtifacts.map(item=><option key={item.id} value={item.id}>{item.title} · {new Date(item.created_at).toLocaleString()}</option>)}</select></div>{selectedGenerated&&<><div className="dashboard-toolbar"><span>{isDashboardPreview(selectedGenerated)?'Draft preview · not verified':selectedGenerated.path}</span><a href={appPath('/api/artifacts/')+selectedGenerated.id+(isDashboardPreview(selectedGenerated)?'?preview=1':'')} target="_blank" rel="noreferrer"><Icon name="arrow"/>{isDashboardPreview(selectedGenerated)?'Open':'Download'}</a></div>{isDashboardPreview(selectedGenerated)?<iframe src={appPath('/api/artifacts/')+selectedGenerated.id+'?preview=1'} title={selectedGenerated.title} sandbox=""/>:selectedGenerated.binary_mime?<ChatFile key={selectedGenerated.sha256} file={selectedGenerated} artifact onImage={setImagePreview}/>:<ArtifactReader key={selectedGenerated.id+':'+selectedGenerated.sha256} artifact={selectedGenerated} artifacts={generatedArtifacts} onOpenArtifact={openGenerated} onPreview={setImagePreview}/>}</>}</>}
 </div></aside>}
 {imagePreview&&<ImageLightbox image={imagePreview} onClose={()=>setImagePreview(null)}/>}
 </div>;
}

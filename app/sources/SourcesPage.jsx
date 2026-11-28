'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
import styles from '../knowledge/knowledge.module.css';
import layout from './sources.module.css';

const partSize=4*1024*1024;
const formatSize=size=>size<1000?size+' B':size<1000000?(size/1000).toFixed(1)+' KB':(size/1000000).toFixed(1)+' MB';
function Icon({name}){
 const paths={database:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0M3 6v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0',file:'M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6',upload:'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'};
 return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
async function post(path,options){
 const response=await fetch(appPath(path),options);
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Error(data?.error||'Upload failed. Try again.');
 return data;
}
async function requestRefresh(method,settings){
 const response=await fetch(appPath('/api/source-refresh'),{method,...(method==='PATCH'?{headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)}:{})});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Source refresh service unavailable.');
 return data;
}
export default function SourcesPage({initialSources,canRefresh,snapshotAt}){
 const input=useRef(null),[sources,setSources]=useState(initialSources);
 const [progress,setProgress]=useState(null),[deleting,setDeleting]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [draftTime,setDraftTime]=useState(null);
 const [refresh,setRefresh]=useState(null),[startingRefresh,setStartingRefresh]=useState(false),[savingRefreshSchedule,setSavingRefreshSchedule]=useState(false),[refreshError,setRefreshError]=useState('');
 useEffect(()=>{
  if(!canRefresh||savingRefreshSchedule||startingRefresh)return;
  let cancelled=false,timer;
  async function poll(){
   try{
    const next=await requestRefresh('GET');if(cancelled)return;
    setRefresh(next);if(next.running||next.autoRefresh)timer=setTimeout(poll,next.running?3000:30000);
   }catch(error){if(!cancelled)setRefreshError(error.message);}
  }
  void poll();return()=>{cancelled=true;clearTimeout(timer);};
 },[canRefresh,savingRefreshSchedule,startingRefresh]);
 async function setAutomaticRefresh(enabled){
  const dailyTime=draftTime??refresh?.dailyTime,timeZone=refresh?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
  if(enabled&&(!dailyTime||!window.confirm('Check R2 daily at '+dailyTime+' ('+timeZone+') and install a newer backend snapshot if available? Published dashboards will not be recalculated.')))return;
  setSavingRefreshSchedule(true);setRefreshError('');
  try{setRefresh(await requestRefresh('PATCH',{enabled,dailyTime,timeZone}));setDraftTime(null);}catch(error){setRefreshError(error.message);}
  finally{setSavingRefreshSchedule(false);}
 }
 async function downloadLatestDump(){
  if(!window.confirm('Download and restore the latest production database snapshot?\n\nThe current snapshot is replaced only after validation. If disk space is insufficient, it stays unchanged. Existing dashboards are not recalculated.'))return;
  setStartingRefresh(true);setRefreshError('');
  try{setRefresh(await requestRefresh('POST'));}
  catch(error){setRefreshError(error.message);}finally{setStartingRefresh(false);}
 }
 async function upload(event){
  const file=event.target.files[0];event.target.value='';
  if(!file||progress||deleting)return;
  setError('');setNotice('');
  if(file.size<1||file.size>100000000){setError('Choose a non-empty file of up to 100 MB.');return;}
  let url;
  setProgress({name:file.name,percent:0});
  try{
   const {source}=await post('/api/sources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,size:file.size})});
   url='/api/sources/'+source.id;
   let complete;
   for(let offset=0;offset<file.size;offset+=partSize){
    const chunk=file.slice(offset,offset+partSize,'application/octet-stream');
    complete=await post(url+'?offset='+offset,{method:'PUT',body:chunk});
    setProgress({name:file.name,percent:Math.floor(complete.received/file.size*100)});
   }
   if(!complete.source)throw Error('The server did not finish saving the file.');
   setSources(previous=>[complete.source,...previous]);setNotice(file.name+' is ready to use in your chats.');
  }catch(error){setError(error.message);if(url)await fetch(appPath(url),{method:'DELETE'}).catch(()=>{});}
  finally{setProgress(null);}
 }
 async function remove(source){
  if(!window.confirm('Delete "'+source.name+'" from your sources? It will no longer be available in future chat requests.'))return;
  setDeleting(source.id);setError('');setNotice('');
  try{
   const response=await fetch(appPath('/api/sources/'+source.id+'?state=ready'),{method:'DELETE'});
   if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'Could not delete the source. Try again.');
   setSources(previous=>previous.filter(item=>item.id!==source.id));setNotice(source.name+' was deleted.');
  }catch(error){setError(error.message);}finally{setDeleting(null);}
 }
 return <main className={styles.page}>
  <header className={styles.header}><Link href="/builder" className={styles.brand}>Analysis Harness</Link><nav className={styles.tabs} aria-label="Workspace"><Link href="/builder">Chats</Link><Link href="/home">Dashboards</Link><Link href="/knowledge">Knowledge</Link><Link href="/sources" aria-current="page">Sources</Link></nav></header>
  <section className={styles.content}>
   <div className={styles.heading}><div><h1>Sources</h1><p>Use your own files alongside the default database. Uploads are private to your account and available in all your chats.</p></div><input ref={input} type="file" hidden onChange={upload}/><button type="button" className={styles.primary} disabled={Boolean(progress||deleting)} onClick={()=>input.current?.click()}><Icon name="upload"/>Upload file</button></div>
   <div className={layout.default}>
    <div className={layout.defaultHeader}>
     <span className={layout.icon}><Icon name="database"/></span>
     <div><h2>Database snapshot</h2><p>Read-only snapshot used for chat questions and calculations.</p></div>
     <span className={layout.badge}>Default</span>
     {canRefresh&&refresh?.available&&<button type="button" className={styles.secondary} disabled={refresh.running||startingRefresh} onClick={downloadLatestDump}>{refresh?.running||startingRefresh?'Updating database…':'Download latest dump'}</button>}
    </div>
    {(refresh?.snapshotAt||snapshotAt)&&<p>Installed snapshot: <time dateTime={refresh?.snapshotAt||snapshotAt}>{new Date(refresh?.snapshotAt||snapshotAt).toUTCString()}</time></p>}
    {!snapshotAt&&!refresh?.snapshotAt&&<p>No database snapshot installed. To add your own dump, follow the local import instructions in README.md.</p>}
    {canRefresh&&refresh?.available&&<div className={layout.refreshSetting}>
     <strong>Daily snapshot import</strong>
     <div className={layout.clock}><label>Time ({refresh?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone}) <input type="time" step="60" value={draftTime??refresh?.dailyTime??''} disabled={!refresh?.available||savingRefreshSchedule} onChange={e=>setDraftTime(e.target.value)}/></label>
      <button className={styles.secondary} disabled={!refresh?.available||savingRefreshSchedule||!(draftTime??refresh?.dailyTime)||(refresh.autoRefresh&&draftTime===null)} onClick={()=>setAutomaticRefresh(true)}>Save schedule</button>
      {refresh?.autoRefresh&&<button className={styles.secondary} disabled={savingRefreshSchedule} onClick={()=>setAutomaticRefresh(false)}>Turn off</button>}
     </div>
     {refresh&&!refresh.available&&<p>Automatic imports are not configured on this server.</p>}
     {refresh?.autoRefresh&&refresh.nextRefreshAt&&<p>Next check: <time dateTime={refresh.nextRefreshAt}>{new Date(refresh.nextRefreshAt).toLocaleString()}</time></p>}
    </div>}
    {canRefresh&&refresh?.message&&<p className={layout.refreshStatus} role="status">{refresh.message}</p>}
    {canRefresh&&refreshError&&<p className={styles.error} role="alert">{refreshError}</p>}
   </div>
   <div className={layout.sectionHeading}><h2>Uploaded files</h2><p>Up to 100 MB per file. Readability depends on the format.</p></div>
   {progress&&<div className={layout.progress}><label htmlFor="source-upload">Uploading {progress.name} · {progress.percent}%</label><progress id="source-upload" max="100" value={progress.percent}/></div>}
   {error&&<p className={styles.error} role="alert">{error}</p>}
   <p className={layout.notice} role="status">{notice}</p>
   {!sources.length?<p className={styles.empty}>No files yet. Upload one, then mention its name in a chat.</p>:<ul className={styles.list}>{sources.map(source=><li className={layout.file} key={source.id}><span className={layout.icon}><Icon name="file"/></span><strong>{source.name}</strong><span className={layout.fileSize}>{formatSize(source.size)}</span><button type="button" className={layout.deleteFile} title="Delete source" aria-label={(deleting===source.id?'Deleting ':'Delete ')+source.name} disabled={Boolean(progress||deleting)} onClick={()=>remove(source)}><Icon name="trash"/></button></li>)}</ul>}
  </section>
 </main>;
}

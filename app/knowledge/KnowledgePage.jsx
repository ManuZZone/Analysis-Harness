'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
import styles from './knowledge.module.css';

function Icon({name}){
 const paths={plus:'M12 5v14M5 12h14',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',close:'m6 6 12 12M6 18 18 6',edit:'m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15l-1 5Z',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7'};
 return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
async function mutate(body){
 const response=await fetch(appPath('/api/knowledge'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to save knowledge.');return data;
}
function EntryEditor({entry,onClose,onSaved,onDeleted}){
 const dialog=useRef(null),cancel=useRef(null);
 const [title,setTitle]=useState(entry.title),[content,setContent]=useState(entry.content);
 const [confirmDelete,setConfirmDelete]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const element=dialog.current;element.showModal();return()=>element.close();},[]);
 useEffect(()=>{if(confirmDelete)cancel.current?.focus();},[confirmDelete]);
 async function save(event){
  event.preventDefault();setBusy(true);setError('');
  try{const data=await mutate({action:'save',id:entry.id,title,content});onSaved(data.entry);}
  catch(error){setError(error.message);}finally{setBusy(false);}
 }
 async function remove(){
  setBusy(true);setError('');
  try{await mutate({action:'delete',id:entry.id});onDeleted(entry.id);}
  catch(error){setError(error.message);}finally{setBusy(false);}
 }
 return <dialog ref={dialog} className={styles.dialog} aria-labelledby="knowledge-editor-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
  <header className={styles.dialogHeader}><h2 id="knowledge-editor-title">{confirmDelete?'Delete knowledge entry?':entry.id?'Edit knowledge':'New knowledge'}</h2><button type="button" className={styles.iconButton} onClick={onClose} disabled={busy} aria-label="Close editor"><Icon name="close"/></button></header>
  {confirmDelete?<><p className={styles.deleteName}>{entry.title}</p><p className={styles.description}>This entry will no longer be available to the agent on future requests. Existing conversations, calculations and dashboards will not be changed.</p>{error&&<p className={styles.error} role="alert">{error}</p>}<footer className={styles.dialogFooter}><button ref={cancel} type="button" className={styles.secondary} disabled={busy} onClick={()=>{setConfirmDelete(false);setError('');}}>Cancel</button><button type="button" className={styles.destructive} disabled={busy} onClick={remove}>{busy?'Deleting…':'Delete entry'}</button></footer></>:<form onSubmit={save}>
   <label className={styles.field}>Title<input required autoFocus value={title} onChange={event=>setTitle(event.target.value)} disabled={busy}/></label>
   <label className={styles.field}>Content<textarea required rows={16} value={content} onChange={event=>setContent(event.target.value)} disabled={busy}/></label>
   {error&&<p className={styles.error} role="alert">{error}</p>}
   <footer className={styles.dialogFooter}>{entry.id&&<button type="button" className={styles.deleteAction} disabled={busy} onClick={()=>{setConfirmDelete(true);setError('');}}><Icon name="trash"/>Delete</button>}<button type="button" className={styles.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className={styles.primary} disabled={busy||!title.trim()||!content.trim()}>{busy?'Saving…':'Save'}</button></footer>
  </form>}
 </dialog>;
}
export default function KnowledgePage({initialEntries}){
 const [entries,setEntries]=useState(initialEntries),[query,setQuery]=useState(''),[editing,setEditing]=useState(null);
 const [tab,setTab]=useState('active'),[busyEntry,setBusyEntry]=useState(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const search=query.trim().toLowerCase();
 const active=entries.filter(entry=>!entry.archived_at).length;
 const scoped=entries.filter(entry=>Boolean(entry.archived_at)===(tab==='archived'));
 const visible=scoped.filter(entry=>(entry.title+'\n'+entry.content).toLowerCase().includes(search)).sort((a,b)=>a.title.localeCompare(b.title));
 function update(entry){setEntries(previous=>[...previous.filter(item=>item.id!==entry.id),entry]);}
 function saved(entry){update(entry);setEditing(null);if(!entry.archived_at)setTab('active');}
 async function move(entry){
  const restore=Boolean(entry.archived_at);
  setBusyEntry(entry.id);setError('');setNotice('');
  try{const data=await mutate({action:restore?'restore':'archive',id:entry.id});update(data.entry);setNotice(restore?'Entry restored.':'Entry archived.');}
  catch(error){setError(error.message);}finally{setBusyEntry(null);}
 }
 function switchTab(event){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const next=event.key==='Home'?'active':event.key==='End'?'archived':tab==='active'?'archived':'active';
  setTab(next);document.getElementById('knowledge-'+next)?.focus();
 }
 function deleted(id){setEntries(previous=>previous.filter(entry=>entry.id!==id));setEditing(null);}
 return <main className={styles.page}>
  <header className={styles.header}><Link href="/builder" className={styles.brand}>Analysis Harness</Link><nav className={styles.tabs} aria-label="Workspace"><Link href="/builder">Chats</Link><Link href="/home">Dashboards</Link><Link href="/knowledge" aria-current="page">Knowledge</Link><Link href="/sources">Sources</Link></nav></header>
  <section className={styles.content}>
   <div className={styles.heading}><div><h1>Knowledge</h1><p>Business definitions and rules the agent can reuse, even when the underlying data changes.</p></div><button type="button" className={styles.primary} onClick={()=>setEditing({title:'',content:''})}><Icon name="plus"/>New entry</button></div>
   <div className={styles.entryTabs} role="tablist" aria-label="Knowledge status" onKeyDown={switchTab}>
    {[['active','Active',active],['archived','Archived',entries.length-active]].map(([id,label,count])=><button key={id} type="button" role="tab" id={'knowledge-'+id} aria-selected={tab===id} aria-controls="knowledge-entries" tabIndex={tab===id?0:-1} onClick={()=>setTab(id)}>{label}<span>{count}</span></button>)}
   </div>
   <div id="knowledge-entries" role="tabpanel" aria-labelledby={'knowledge-'+tab}>
    <div className={styles.toolbar}><label className={styles.search}><Icon name="search"/><input type="search" aria-label="Search knowledge" placeholder="Search titles and content" value={query} onChange={event=>setQuery(event.target.value)}/></label><span>{visible.length} {visible.length===1?'entry':'entries'}</span></div>
    <div className="sr-only" role="status">{notice}</div>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    <ul className={styles.list}>{visible.map(entry=><li className={styles.entryRow} key={entry.id}>
     <button type="button" className={styles.entry} onClick={()=>setEditing(entry)}><span><strong>{entry.title}</strong><span className={styles.preview}>{entry.content}</span></span><Icon name="edit"/></button>
     <button type="button" className={styles.secondary} aria-label={(entry.archived_at?'Restore ':'Archive ')+entry.title} disabled={Boolean(busyEntry)} onClick={()=>move(entry)}>{entry.archived_at?'Restore':'Archive'}</button>
    </li>)}</ul>
    {!visible.length&&<p className={styles.empty}>{search?'No entries match your search.':tab==='archived'?'No archived entries. Restore a note to make it available to the agent again.':'No active entries. Add a note to guide future requests.'}</p>}
   </div>
  </section>
  {editing&&<EntryEditor key={editing.id||'new'} entry={editing} onClose={()=>setEditing(null)} onSaved={saved} onDeleted={deleted}/>}
 </main>;
}

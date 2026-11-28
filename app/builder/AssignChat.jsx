'use client';
import {useEffect,useState} from 'react';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
export default function AssignChat({id,title,busy,onError}){
 const [users,setUsers]=useState(null),[sending,setSending]=useState(false),[failed,setFailed]=useState(false);
 const url=appPath('/api/conversations/')+id;
 useEffect(()=>{const controller=new AbortController();fetch(url+'?recipients',{cache:'no-store',signal:controller.signal}).then(async r=>{if(!r.ok)throw Error();setUsers(await r.json());}).catch(()=>{if(!controller.signal.aborted)setFailed(true);});return()=>controller.abort();},[url]);
 async function assign(recipientId){
  const target=users?.find(u=>u.id===recipientId);if(!target||sending)return;
  if(!window.confirm('Transfer “'+title+'” to '+target.email+'? They will own this chat, its messages, attachments, workflows and dashboards. Any schedule stays unchanged. You will lose access.'))return;
  setSending(true);try{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'transfer',recipientId})});if(!response.ok)throw Error((await response.json()).error||'Transfer failed.');window.location.replace(appPath('/builder'));}
  catch(e){onError(e.message);setSending(false);}
 }
 const hint=failed?'Recipients unavailable':!users?'Loading recipients…':'Assign to…';
 return <select className="chat-assignee" aria-label="Assign chat to another member" title={users?.length?'Transfer this entire analysis to another member':'Recipients appear after their first sign-in'} value="" disabled={busy||sending||!users?.length} onChange={e=>assign(e.target.value)}><option value="">{sending?'Assigning…':hint}</option>{users?.map(u=><option key={u.id} value={u.id}>{u.email}</option>)}</select>;
}

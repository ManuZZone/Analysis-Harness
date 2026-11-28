'use client';
import {useState} from 'react';
import {appPath} from '../../lib/app-path';
import {workspaceFetch} from '../../lib/workspace-fetch';
export default function ViewAsSelect({members,selected=''}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function change(member){
  setBusy(true);setError('');try{
   const response=await workspaceFetch(appPath('/api/auth/workspace'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({member:member||null})});
   if(!response.ok)throw Error((await response.json()).error||'Workspace unavailable.');
   window.location.replace(appPath('/builder'));
  }catch(e){setBusy(false);setError(e.message);}
 }
 return <>{members?<label className="account-view-as">Workspace <select aria-label="Active workspace" value={selected} disabled={busy} onChange={e=>change(e.target.value)}><option value="">My workspace</option>{members.map(m=><option key={m.id} value={m.id}>{m.email}</option>)}</select></label>:<button type="button" disabled={busy} onClick={()=>change('')}>Return to my workspace</button>}{error&&<small role="alert">{error}</small>}</>;
}

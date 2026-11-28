'use client';
import {useEffect,useState} from 'react';
import {appPath} from '../../lib/app-path';
import {workspaceFetch as fetch} from '../../lib/workspace-fetch';
export default function WorkflowResources({conversationId}){
 const [data,setData]=useState(null),[error,setError]=useState('');
 useEffect(()=>{const c=new AbortController();fetch(appPath('/api/conversations/')+conversationId+'?resources',{signal:c.signal,cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Could not load resources.');if(!c.signal.aborted)setData(d);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[conversationId]);
 return <section className="inspector-section workflow-resources" aria-label="Published workflow resources"><h2>Workflow resources</h2>
 {error?<p role="alert">{error}</p>:!data?<p role="status">Loading resources…</p>:!data.publishedAt?<p>No calculation has been published in this chat yet.</p>:<>
 <p>{data.tables.length} tables from the latest published calculation. Snapshot: {data.snapshotAt}.</p>
 {['Extract','Mart','Result'].map(kind=>{const tables=data.tables.filter(t=>t.kind===kind);return tables.length>0&&<section key={kind}><h3>{{Extract:'Source extracts',Mart:'Prepared marts',Result:'Calculation result'}[kind]} · {tables.length}</h3><ul>{tables.map(t=><li key={t.relation}><strong>{t.name}</strong><code>agent_marts.{t.relation}</code></li>)}</ul></section>;})}
 </>}</section>;
}

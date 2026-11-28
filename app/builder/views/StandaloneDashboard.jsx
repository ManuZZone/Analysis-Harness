'use client';
import {useState} from 'react';
import Link from 'next/link';
import {appPath} from '../../../lib/app-path';
import {workspaceFetch as fetch} from '../../../lib/workspace-fetch';
import InteractiveDashboard from '../InteractiveDashboard';
import styles from './standalone-dashboard.module.css';

export default function StandaloneDashboard({id,pinId,canOpenWorkflow,canEdit,initialPinned}){
 const [pinned,setPinned]=useState(initialPinned),[unpinning,setUnpinning]=useState(false),[error,setError]=useState('');
 async function unpin(){
  setUnpinning(true);setError('');
  try{
   const response=await fetch(appPath('/api/dashboard-views/')+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'unpin'})});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to remove the pin.');
   setPinned(data.pinned);
  }catch(error){setError(error.message);}finally{setUnpinning(false);}
 }
 return <div className={styles.page}>
  <nav className={styles.navigation} aria-label="Dashboard navigation"><Link href="/builder">Home</Link><a href={appPath('/home')}>Shared dashboards</a>{canEdit&&(pinned?<button className={styles.unpin} type="button" onClick={unpin} disabled={unpinning} title="Remove from shared dashboards" aria-label="Unpin dashboard">{unpinning?<span className="spinner" aria-hidden="true"/>:<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5-4 2-3 4v4l-8-8h4l4-3 2-4Z" fill="currentColor"/><path d="m2 22 8-8"/></svg>}{unpinning?'Removing…':'Unpin'}</button>:<span className={styles.pinStatus} role="status">Not pinned</span>)}</nav>
  {error&&<p className={styles.error} role="alert">{error}</p>}
  <main className={`view-standalone ${styles.box}`}><InteractiveDashboard key={id} id={id} standalone canOpenWorkflow={canOpenWorkflow}/></main>
 </div>;
}

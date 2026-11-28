import Link from 'next/link';
import {listPinnedDashboards} from '../../lib/dashboard-pins';
import styles from './home.module.css';

export default async function SharedDashboards(){
 const dashboards=await listPinnedDashboards();
 return <main className={styles.page}>
  <header className={styles.header}><Link href="/builder" aria-label="Analysis Harness home">Analysis Harness</Link><nav className={styles.tabs} aria-label="Workspace"><Link href="/builder">Chats</Link><Link href="/home" aria-current="page">Dashboards</Link><Link href="/knowledge">Knowledge</Link><Link href="/sources">Sources</Link></nav></header>
  <div className={styles.content}>
   <div className={styles.heading}>
    <span className={styles.mark}><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h5v5H4zM15 14h5v5h-5zM9 7h8v7"/></svg></span>
    <h1>Dashboards</h1>
    <p>Pinned dashboards shared by workspace members.</p>
   </div>
   <section className={styles.grid} aria-label="Dashboards">
    {dashboards.map(dashboard=><Link className={styles.card} key={dashboard.id} href={'/builder/views/'+dashboard.id}>
     <div><h2>{dashboard.title}</h2><p>By {dashboard.author} · Pinned</p></div>
     <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
    </Link>)}
   </section>
   {!dashboards.length&&<p className={styles.empty}>No pinned dashboards yet. Use Pin in a chat’s dashboard preview to show it here.</p>}
  </div>
 </main>;
}

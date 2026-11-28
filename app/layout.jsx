import './globals.css';
import {currentUser} from '../lib/auth';
import ViewAsSelect from './builder/ViewAsSelect';
import {appPath} from '../lib/app-path';
export const metadata = { title: 'Analysis Harness', description: 'Local analytics workflows powered by a read-only raw clone.' };
export default async function Layout({children}) { const user=await currentUser();return <html lang="en"><head><style>{`@font-face{font-family:Nunito;src:url("${appPath('/nunito-sans.woff2')}") format("woff2");font-weight:400 700;font-display:swap}`}</style></head><body data-workspace={user?.id}>{user?.operator&&<aside className="delegation-banner" aria-label="Active workspace"><span>Acting as <strong>{user.email}</strong></span><ViewAsSelect/></aside>}{children}</body></html>; }

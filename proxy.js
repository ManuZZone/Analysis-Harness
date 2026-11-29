import {NextResponse} from 'next/server';
import {appPath} from './lib/app-path';
import {authOrigin,sessionCookie,sessionUser,workspaceCookie} from './lib/auth';
import {canReadDashboard,ownsResource,sharedDashboardRevision} from './lib/ownership';

const publicPaths=new Set(['/login','/api/auth/login','/api/auth/local','/api/auth/callback/cloudflare','/favicon.ico','/nunito-sans.woff2']);
const internalPaths=new Set(['/api/internal/source-idle','/api/internal/quick-answer']);
const fail=(status,error)=>NextResponse.json({error},{status,headers:{'Cache-Control':'private, no-store'}});
export async function proxy(request){
 const path=request.nextUrl.pathname;
 const length=Number(request.headers.get('content-length')||0);
 if(path.startsWith('/api/')&&length>16*1024*1024)return fail(413,'Request body too large.');
 if(path.startsWith('/_next/')||publicPaths.has(path))return NextResponse.next();
 // Existing machine endpoints retain their shared-key validation, never browser-session access.
 if(internalPaths.has(path))return NextResponse.next();
 if(path.startsWith('/api/internal/pipeline/'))return new NextResponse(null,{status:410});
 try{
  const user=await sessionUser(request.cookies.get(sessionCookie)?.value,request.cookies.get(workspaceCookie)?.value);
  if(!user){
   if(path.startsWith('/api/'))return fail(401,'Sign in to Analysis Harness.');
   return NextResponse.redirect(new URL(appPath('/login'),authOrigin()));
  }
  if(!['GET','HEAD','OPTIONS'].includes(request.method)&&request.headers.get('origin')!==authOrigin())return fail(403,'Same-origin request required.');
  if(path.startsWith('/api/')&&request.headers.get('sec-fetch-site')==='cross-site')return fail(403,'Same-origin request required.');
  const expected=request.headers.get('x-workspace-id'),write=!['GET','HEAD','OPTIONS'].includes(request.method);
  if(path.startsWith('/api/')&&path!=='/api/auth/logout'&&(expected!==null||(write&&(user.operator||user.canViewAs)))&&expected!==user.id)return fail(409,'Workspace changed. Reload this page before continuing.');
  let allowed=['/','/home','/builder','/knowledge','/sources','/api/sources','/api/knowledge','/api/builder','/api/models','/api/auth/session','/api/auth/logout'].includes(path);
  if(path==='/api/auth/workspace')allowed=Boolean(user.canViewAs||user.operator);
  if(path==='/builder/view-as'||/^\/api\/view-as\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(path))allowed=user.canViewAs===true;
  if(['/api/n8n/open','/api/catalog','/api/run','/api/source-refresh'].includes(path))allowed=user.is_admin;
  if(/^\/api\/sources\/[0-9a-f-]{36}$/i.test(path))allowed=true;
  const resource=path.match(/^\/api\/(conversations|builder|analyses|dashboard-views|harness|artifacts|attachments)\/([^/]+)(\/renderer)?$/);
  if(resource&&(!resource[3]||resource[1]==='dashboard-views'))allowed=resource[1]==='dashboard-views'?await canReadDashboard(user,resource[2]):await ownsResource(user,resource[1],resource[2]);
  const schedule=path.match(/^\/api\/analyses\/([^/]+)\/schedule$/);
  if(schedule)allowed=await ownsResource(user,'analyses',schedule[1]);
  const page=path.match(/^\/builder\/(views|dashboard)\/([^/]+)$/);
  if(page)allowed=page[1]==='views'?Boolean(await sharedDashboardRevision(page[2]))||await canReadDashboard(user,page[2]):await ownsResource(user,'builder',page[2]);
  if(!allowed)return fail(404,'Resource not found.');
  if(user.operator&&path.startsWith('/api/')&&write)console.info('Analysis Harness delegated request',JSON.stringify({actor:user.operator.id,member:user.id,method:request.method,path}));
  const response=NextResponse.next();response.headers.set('Cache-Control','private, no-store');return response;
 }catch{return fail(503,'Authentication is temporarily unavailable.');}
}
export const config={matcher:['/((?!_next/static|_next/image).*)']};

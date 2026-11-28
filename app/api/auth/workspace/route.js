import {authOrigin,eligibleMember,sessionActor,sessionCookie,sessionUser,setScopedCookie,workspaceCookie,workspaceProof} from '../../../../lib/auth';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request){
 if(request.headers.get('origin')!==authOrigin())return reply({error:'Same-origin request required.'},403);
 const token=request.cookies.get(sessionCookie)?.value,actor=await sessionActor(token);
 if(!actor?.canViewAs)return reply({error:'Resource not found.'},404);
 const current=await sessionUser(token,request.cookies.get(workspaceCookie)?.value);
 if(!current||current.id!==request.headers.get('x-workspace-id'))return reply({error:'Workspace changed. Reload this page.'},409);
 const body=await request.json().catch(()=>null),id=body?.member;
 if(id!==null&&!await eligibleMember(id,actor))return reply({error:'Member not available.'},404);
 const response=reply({ok:true});
 setScopedCookie(response,workspaceCookie,id?id+'.'+workspaceProof(token,id):'',id?'':'Max-Age=0');
 console.info('Analysis Harness workspace switch',JSON.stringify({actor:actor.id,from:current.id,to:id||actor.id}));return response;
}

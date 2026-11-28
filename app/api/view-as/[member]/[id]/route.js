import {authOrigin} from '../../../../../lib/auth';
import {memberId,viewAsContext} from '../../../../../lib/view-as';
import {observedDashboard,queryDashboardView} from '../../../../../lib/dashboard-views';
import {frameResponse} from '../../../../../lib/dashboard-renderer-response';
const headers={'Cache-Control':'private, no-store'};
const fail=(status=404)=>Response.json({error:status===403?'Read-only view.':'Dashboard unavailable.'},{status,headers});
export async function GET(request,{params}){
 const {member,id}=await params;if(!memberId(id)||!await viewAsContext(member))return fail();
 try{const render=new URL(request.url).searchParams.get('renderer')==='1';const v=await observedDashboard(member,id,render);if(render)return v?frameResponse(request,v):fail();return Response.json(v,{headers});}catch{return fail();}
}
export async function POST(request,{params}){
 if(request.headers.get('origin')!==authOrigin())return fail(403);
 const {member,id}=await params;if(!memberId(id)||!await viewAsContext(member))return fail();
 try{const input=await request.json();if(input?.action!=='query')return fail(403);return Response.json(await queryDashboardView(id,input,member),{headers});}catch{return fail();}
}

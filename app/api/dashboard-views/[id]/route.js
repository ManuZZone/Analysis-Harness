import {dashboardQueryError,recordDashboardQuery} from '../../../../lib/dashboard-query-messages';
import {pinDashboard} from '../../../../lib/dashboard-pins';
import {ownsResource} from '../../../../lib/ownership';
import {authOrigin,requireUser} from '../../../../lib/auth';
import {resourceAccess} from '../../../../lib/ownership';
import {dashboardViewDetails,approveDashboardView,updateDashboardResult,queryDashboardView} from '../../../../lib/dashboard-views';
export async function GET(request,{params}){const denied=await resourceAccess('dashboard-views',(await params).id,true);if(denied)return denied;
 try{return Response.json(await dashboardViewDetails((await params).id),{headers:{'Cache-Control':'private, no-store'}});}
 catch(error){return Response.json({error:error.message},{status:400});}
}
export async function POST(request,{params}){const denied=await resourceAccess('dashboard-views',(await params).id,true);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 const {id}=await params;let querying=false;const owner=await ownsResource(await requireUser(),'dashboard-views',id);
 try{
  const body=await request.json();querying=body.action==='query';
  if(!querying&&!owner)return Response.json({error:'Resource not found.'},{status:404});
  if(body.action==='pin')return Response.json(await pinDashboard(id,true));
  if(body.action==='unpin')return Response.json(await pinDashboard(id,false));
  if(body.action==='update-result')return Response.json(await updateDashboardResult(id,body));
  if(body.action==='approve')return Response.json(await approveDashboardView(id,body));
  if(querying){
   const result=await queryDashboardView(id,body);
   if(owner)await recordDashboardQuery(id).catch(()=>console.error('Dashboard recovery notice could not be saved.',id));
   return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});
  }
  throw Error('Unknown dashboard action.');
 }catch(error){
  if(!querying)return Response.json({error:error.message},{status:400});
  const failure=dashboardQueryError(error);
  if(owner)await recordDashboardQuery(id,failure).catch(()=>console.error('Dashboard error notice could not be saved.',id));
  return Response.json({error:failure.message,code:failure.code},{status:400,headers:{'Cache-Control':'private, no-store'}});
 }
}

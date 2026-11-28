import {resourceAccess} from '../../../../../lib/ownership';
import {frameResponse} from '../../../../../lib/dashboard-renderer-response';
import {dashboardRenderer} from '../../../../../lib/dashboard-views';
export async function GET(request,{params}){const denied=await resourceAccess('dashboard-views',(await params).id,new URL(request.url).searchParams.get('source')!=='1');if(denied)return denied;
 try{
  const html=await dashboardRenderer((await params).id);
  if(new URL(request.url).searchParams.get('source')==='1')return new Response(html,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="dashboard.html"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  return frameResponse(request,html);
 }catch{return new Response('Renderer unavailable.',{status:400,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store'}});}
}

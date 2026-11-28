import {authOrigin,requireUser} from '../../../lib/auth';
import {analytics} from '../../../lib/analytics-store';
import {managedRefreshStatus,sourceRefreshStatus} from '../../../lib/source-refresh';
export async function GET(){
 if(!(await requireUser()).is_admin)return Response.json({error:'Administrator access required.'},{status:403});
 try{return Response.json(await sourceRefreshStatus(),{headers:{'Cache-Control':'no-store'}});}
 catch(error){return Response.json({error:error.message},{status:503});}
}
export async function POST(request){return changeRefresh(request,false);}
export async function PATCH(request){return changeRefresh(request,true);}
async function changeRefresh(request,schedule){
 if(!(await requireUser()).is_admin)return Response.json({error:'Administrator access required.'},{status:403});
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{
  const body=schedule?await request.json().catch(()=>null):null;
  if(schedule&&(typeof body?.enabled!=='boolean'||(body.enabled&&(typeof body.dailyTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.dailyTime)||typeof body.timeZone!=='string'||!body.timeZone||body.timeZone.length>100))))return Response.json({error:'Choose a daily time and time zone.'},{status:400});
  if(!process.env.SOURCE_REFRESH_URL){
   if(!(await managedRefreshStatus()))return Response.json({error:'Source import is not configured.'},{status:503});
   if(schedule){
    if(body.enabled){
     try{new Intl.DateTimeFormat('en',{timeZone:body.timeZone});}catch{return Response.json({error:'Unknown time zone.'},{status:400});}
     await analytics.query('UPDATE source_import_schedule SET enabled=true,daily_time=$1,time_zone=$2,next_at=analysis_next_daily($1::time,$2,now()) WHERE singleton',[body.dailyTime,body.timeZone]);
    }else await analytics.query('UPDATE source_import_schedule SET enabled=false,next_at=NULL WHERE singleton');
   }else if(!(await analytics.query('UPDATE source_import_schedule SET requested=true WHERE singleton AND NOT running AND NOT requested')).rowCount)return Response.json({error:'An import is already pending.'},{status:409});
   return Response.json(await managedRefreshStatus(),{status:schedule?200:202});
  }
  const response=await fetch(process.env.SOURCE_REFRESH_URL+(schedule?'/schedule':'/refresh'),{method:'POST',headers:{'X-Demo-Key':process.env.DEMO_SHARED_KEY,...(schedule?{'Content-Type':'application/json'}:{})},body:schedule?JSON.stringify({enabled:body.enabled,dailyTime:body.dailyTime,timeZone:body.timeZone}):undefined,cache:'no-store'});
  return Response.json(await response.json(),{status:response.status,headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Source refresh service unavailable.'},{status:503});}
}

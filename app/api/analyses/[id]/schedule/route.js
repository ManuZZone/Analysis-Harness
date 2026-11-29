import {authOrigin} from '../../../../../lib/auth';
import {resourceAccess} from '../../../../../lib/ownership';
import {getAnalysisSchedule,saveAnalysisSchedule} from '../../../../../lib/analysis-scheduling';

export async function GET(request,{params}){
 const {id}=await params,denied=await resourceAccess('analyses',id);if(denied)return denied;
 try{return Response.json(await getAnalysisSchedule(id),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Unable to load this schedule.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
}
export async function POST(request,{params}){
 const {id}=await params,denied=await resourceAccess('analyses',id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{return Response.json(await saveAnalysisSchedule(id,await request.json()),{headers:{'Cache-Control':'private, no-store'}});}
 catch{return Response.json({error:'Unable to save this schedule.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
}

import {authOrigin} from '../../../../../lib/auth';
import {resourceAccess} from '../../../../../lib/ownership';
import {getAnalysisSchedule,saveAnalysisSchedule} from '../../../../../lib/analysis-scheduling';

export async function GET(request,{params}){
 const {id}=await params,denied=await resourceAccess('analyses',id);if(denied)return denied;
 try{return Response.json(await getAnalysisSchedule(id),{headers:{'Cache-Control':'private, no-store'}});}
 catch(error){return Response.json({error:error.message},{status:400});}
}
export async function POST(request,{params}){
 const {id}=await params,denied=await resourceAccess('analyses',id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{return Response.json(await saveAnalysisSchedule(id,await request.json()),{headers:{'Cache-Control':'private, no-store'}});}
 catch(error){return Response.json({error:error.message},{status:400});}
}

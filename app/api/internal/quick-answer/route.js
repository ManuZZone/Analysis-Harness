import {quickAnswer} from '../../../../lib/quick-answer';
import {SnapshotPlanError} from '../../../../lib/snapshot-query';
export async function POST(request){
 try{const {job,args}=await request.json();return Response.json(await quickAnswer(request.headers.get('x-quick-ticket'),job,args),{headers:{'Cache-Control':'no-store'}});}
 catch(e){return Response.json({error:e instanceof SnapshotPlanError?e.message:'The direct read could not be completed for this scope. No workflow was run.'},{status:400,headers:{'Cache-Control':'no-store'}});}
}

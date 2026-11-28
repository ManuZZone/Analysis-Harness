import {authOrigin} from '../../../../lib/auth';
import {resourceAccess} from '../../../../lib/ownership';
import {finishAgent,agentAPI} from '../../../../lib/harness';
export async function GET(request,{params}){const denied=await resourceAccess('harness',(await params).id);if(denied)return denied;
 try{const {id}=await params;const job=await finishAgent(id);return Response.json(new URL(request.url).searchParams.has('status')?{status:job.status}:job);}
 catch(error){return Response.json({error:error.message},{status:502});}
}
export async function POST(request,{params}){const denied=await resourceAccess('harness',(await params).id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{const {id}=await params;return Response.json(await agentAPI('/jobs/'+id+'/cancel',{}));}
 catch(error){return Response.json({error:error.message},{status:502});}
}

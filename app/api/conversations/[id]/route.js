import {transferRecipients,transferConversation} from '../../../../lib/conversation-handoffs';
import {workflowResources} from '../../../../lib/workflow-resources';
import {authOrigin} from '../../../../lib/auth';
import {archiveConversation,deleteConversation,previewDeletion} from '../../../../lib/conversation-lifecycle';
import {resourceAccess} from '../../../../lib/ownership';
import {getConversation,renameConversation} from '../../../../lib/conversations';
export async function POST(request,{params}){
 const {id}=await params,denied=await resourceAccess('conversations',id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{const {action,title,confirmation,recipientId}=await request.json();
  if(action==='transfer')return Response.json(await transferConversation(id,recipientId));
  if(action==='rename')return Response.json(await renameConversation(id,title));
  if(action==='archive'||action==='restore')return Response.json(await archiveConversation(id,action==='archive'));
  if(action==='delete-preview')return Response.json(await previewDeletion(id));
  if(action==='delete')return Response.json(await deleteConversation(id,confirmation));
  return Response.json({error:'Unknown conversation action.'},{status:400});
 }catch{return Response.json({error:'Unable to update this conversation.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
}
export async function GET(request,{params}){const denied=await resourceAccess('conversations',(await params).id);if(denied)return denied;
 try{const {id}=await params;if(new URL(request.url).searchParams.has('recipients'))return Response.json(await transferRecipients(id),{headers:{'Cache-Control':'private, no-store'}});if(new URL(request.url).searchParams.has('resources'))return Response.json(await workflowResources(id),{headers:{'Cache-Control':'private, no-store'}});return Response.json(await getConversation(id));}
 catch{return Response.json({error:'Unable to load this conversation.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
}

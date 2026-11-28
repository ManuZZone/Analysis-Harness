import {requireStableSource} from '../../../lib/source-refresh';
import {analytics} from '../../../lib/analytics-store';
import {authOrigin,requireUser} from '../../../lib/auth';
import {startAgent} from '../../../lib/harness';
import {dashboardOptimizationContext} from '../../../lib/dashboard-views';
import {availableModels} from '../../../lib/models';
import {imageMime} from '../../../harness/image-mime.mjs';
import {listConversations,getConversation,createConversation,saveMessage} from '../../../lib/conversations';
import {storageUsage} from '../../../lib/storage-usage';
export async function GET(request){try{const user=await requireUser();if(new URL(request.url).searchParams.has('storage'))return Response.json(await storageUsage(user.id),{headers:{'Cache-Control':'private, no-store'}});const plans=(await analytics.query('SELECT p.id,p.created_at,p.definition,p.workflow_id,p.published_at,r.published_at AS refreshed_at FROM plans p JOIN conversations c ON c.id=p.conversation_id LEFT JOIN publication pub ON pub.plan_id=p.id LEFT JOIN runs r ON r.id=pub.run_id WHERE c.owner_id=$1 AND c.deleted_at IS NULL AND c.deleting_at IS NULL ORDER BY p.created_at DESC',[user.id])).rows;return Response.json({plans,conversations:await listConversations()});}catch{return Response.json({error:'The analytics store is unavailable.'},{status:503});}}
export async function POST(request){
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 const multipart=request.headers.get('content-type')?.startsWith('multipart/form-data');
 const body=multipart?await request.formData():await request.json();
 const {prompt='',model,effort,conversationId:requestedConversationId,planId,optimizeViewId}=multipart?{prompt:body.get('prompt')||'',model:body.get('model'),effort:body.get('effort')||undefined,conversationId:body.get('conversationId')||undefined,planId:body.get('planId')||undefined,optimizeViewId:body.get('optimizeViewId')||undefined}:body;
 const files=multipart?body.getAll('files').filter(file=>typeof file!=='string'):[];
 if(typeof prompt!=='string'||(!prompt.trim()&&!files.length))return Response.json({error:'Write a message or attach a file.'},{status:400});
 let conversationId,lock;
 try{
  await requireStableSource();
  const {models,inputs,efforts}=await availableModels();
  if(typeof model!=='string'||!models.includes(model))throw new Error('Choose an available model.');
  const selectedEffort=effort??efforts[model].default;
  if(!efforts[model].levels.includes(selectedEffort))throw new Error('Choose an effort supported by the selected model.');
  const selectedModel=model,modelInput=inputs[model];
  for(const file of files)if(imageMime(Buffer.from(await file.arrayBuffer()))&&!modelInput.includes('image'))throw new Error('The selected model does not support images. Choose a model with visual input.');
  const previous=requestedConversationId?await getConversation(requestedConversationId):null;
  if(optimizeViewId&&!previous)throw Error('Open the dashboard in its conversation to optimize it.');
  const currentPlan=planId?previous?.plans.find(plan=>plan.id===planId):previous?.plans.at(-1);
  if(planId&&!currentPlan)throw new Error('The selected plan does not belong to this conversation.');
  conversationId=previous?.conversation.id||await createConversation(prompt||files.map(file=>file.name).join(', '));
  lock=await analytics.connect();await lock.query('SELECT pg_advisory_lock(hashtext($1))',['conversation:'+conversationId]);
  const actor=await requireUser();const state=(await lock.query('SELECT deleted_at,deleting_at FROM conversations WHERE id=$1 AND owner_id=$2',[conversationId,actor.id])).rows[0];
  if(!state||state.deleted_at||state.deleting_at)throw Error('Conversation unavailable.');
  if((await lock.query("SELECT 1 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1 AND r.status IN ('starting','running') LIMIT 1",[conversationId])).rowCount)return Response.json({error:'Chat resumes when the approved calculation finishes.',conversationId},{status:409});
  const optimization=optimizeViewId?await dashboardOptimizationContext(conversationId,optimizeViewId):null;
  const saved=await saveMessage(conversationId,'user',prompt,files);
  const history=(previous?.messages||[]).map(({role,content,attachments})=>({role,content,attachments}));
  const job=await startAgent({conversationId,model:selectedModel,prompt,history,currentPlan,optimization,attachments:saved.attachments,modelInput,effort:selectedEffort,effortLevels:efforts[model].levels});
  return Response.json({conversationId,jobId:job.id},{status:202});
 }catch(error){return Response.json({error:error.message,conversationId},{status:502});}
 finally{if(lock){await lock.query('SELECT pg_advisory_unlock(hashtext($1))',['conversation:'+conversationId]);lock.release();}}
}

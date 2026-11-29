import {requireStableSource} from '../../../../lib/source-refresh';
import {analytics} from '../../../../lib/analytics-store';
import {authOrigin} from '../../../../lib/auth';
import {resourceAccess} from '../../../../lib/ownership';
import {getPlan,getDashboard} from '../../../../lib/analytics-store';
import {workflowForReview,createReviewDraft,publishWorkflow,triggerWorkflow,workflowExecutions} from '../../../../lib/workflow-builder';
export async function GET(request,{params}){const denied=await resourceAccess('builder',(await params).id);if(denied)return denied;try{const {id}=await params;const plan=await getPlan(id),dashboard=await getDashboard(id);const executions=plan.workflow_id?await workflowExecutions(plan.workflow_id):null;return Response.json({plan,dashboard:dashboard?{id:dashboard.id,published_at:dashboard.published_at,html:dashboard.dashboard_html}:null,workflow:await workflowForReview(plan),executions:executions?.data||[]});}catch{return Response.json({error:'Unable to load this builder resource.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}}
export async function POST(request,{params}){const denied=await resourceAccess('builder',(await params).id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 const lock=await analytics.connect();let conversationId;
 try{const {id}=await params;const {action}=await request.json();
 conversationId=(await lock.query('SELECT conversation_id FROM plans WHERE id=$1',[id])).rows[0]?.conversation_id;
 await lock.query('SELECT pg_advisory_lock(hashtext($1))',['conversation:'+conversationId]);
 const state=(await lock.query('SELECT deleting_at,deleted_at FROM conversations WHERE id=$1',[conversationId])).rows[0];
 if(!state||state.deleting_at||state.deleted_at)throw Error('Conversation unavailable.');
 await requireStableSource();if(action==='review')return Response.json({plan:await createReviewDraft(id)});if(action==='publish')return Response.json({plan:await publishWorkflow(id)});if(action==='refresh')return Response.json(await triggerWorkflow(id));return Response.json({error:'Unknown action.'},{status:400});}catch(error){return Response.json({error:error.message},{status:502});}
 finally{await lock.query('SELECT pg_advisory_unlock(hashtext($1))',['conversation:'+conversationId]);lock.release();}
}

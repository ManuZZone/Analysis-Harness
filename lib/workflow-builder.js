import {nativeWorkflow} from './native-workflow';
import {analytics,getPlan,validatePlan} from './analytics-store';

export async function api(path,method='GET',body){
 const response=await fetch(process.env.N8N_API_URL+path,{method,redirect:'manual',headers:{'Content-Type':'application/json','X-N8N-API-KEY':process.env.N8N_API_KEY},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw new Error('Local n8n API returned HTTP '+response.status);
 return response.json();
}
export async function compileWorkflow(plan){validatePlan(plan.definition);return plan.workflow_template||nativeWorkflow(plan);}
export async function workflowForReview(plan){return plan.workflow_id?api('/workflows/'+encodeURIComponent(plan.workflow_id)):compileWorkflow(plan);}
export async function createReviewDraft(planId){
 const db=await analytics.connect();
 try{await db.query('BEGIN');const result=await db.query('SELECT * FROM plans WHERE id=$1 FOR UPDATE',[planId]);const plan=result.rows[0];if(!plan)throw new Error('Plan not found.');
  if(plan.workflow_id){await db.query('COMMIT');return plan;}
  const workflow=await api('/workflows','POST',await compileWorkflow(plan));
  const saved=await db.query('UPDATE plans SET workflow_id=$2 WHERE id=$1 RETURNING *',[planId,workflow.id]);await db.query('COMMIT');return saved.rows[0];
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
export async function publishWorkflow(planId){
 const db=await analytics.connect();
 try{await db.query('BEGIN');const result=await db.query('SELECT * FROM plans WHERE id=$1 FOR UPDATE',[planId]);const plan=result.rows[0];if(!plan)throw new Error('Plan not found.');
  if(plan.published_at){await db.query('COMMIT');return plan;}
  if(!plan.workflow_id)throw new Error('Create the inactive draft and review its code in n8n before publishing.');
  await api('/workflows/'+encodeURIComponent(plan.workflow_id)+'/activate','POST',{});
  const saved=await db.query('UPDATE plans SET published_at=now() WHERE id=$1 RETURNING *',[planId]);await db.query('COMMIT');return saved.rows[0];
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
export async function triggerWorkflow(planId){
 const plan=await getPlan(planId);if(!plan.published_at)throw new Error('Publish the plan first.');
 const response=await fetch((process.env.N8N_INTERNAL_URL||'http://n8n:5678')+'/webhook/analytics-build-'+plan.id,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','x-demo-key':process.env.DEMO_SHARED_KEY},body:'{}'});
 if(response.status===404)throw new Error('n8n is still registering the newly published webhook. Wait a few seconds, then choose Refresh aggregates again.');
 if(!response.ok)throw new Error('Refresh trigger returned HTTP '+response.status);
 return {accepted:true,workflowId:plan.workflow_id};
}
export async function workflowExecutions(workflowId){return api('/executions?workflowId='+encodeURIComponent(workflowId)+'&limit=5');}

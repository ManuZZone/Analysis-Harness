import {analytics} from './analytics-store';

export function dashboardQueryError(error){
 if(['DASHBOARD_CHART_DATE','DASHBOARD_CHART_VALUE'].includes(error.code))return {code:error.code,message:error.message};
 if(error.message==='Invalid daily chart data.')return {code:'DASHBOARD_CHART_DATA',message:'The returned daily chart does not match the declared date/value format.'};
 if(error.message==='Choose a valid UTC interval with start before end.')return {code:'DASHBOARD_DATE_RANGE',message:'Choose a valid date range with the start before the end.'};
 if(error.message==='Review and approve this view before querying published results.')return {code:'DASHBOARD_APPROVAL',message:'This new data query still needs your approval. The calculation does not need to be restarted just to approve the view.'};
 const sqlState=typeof error.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)?error.code:null;
 return {code:sqlState?'DATABASE_'+sqlState:'DASHBOARD_QUERY_FAILED',message:sqlState?'The database rejected the dashboard query (SQLSTATE '+sqlState+').':'The dashboard request could not be completed or its returned data did not match the view contract.'};
}
export async function recordDashboardQuery(viewId,failure=null){
 const db=await analytics.connect();
 try{
  await db.query('BEGIN');
  const view=(await db.query('SELECT conversation_id,last_query_error FROM dashboard_views WHERE id=$1 FOR UPDATE',[viewId])).rows[0];
  if(!view){await db.query('ROLLBACK');return;}
  if(failure?.code===view.last_query_error?.code&&failure?.message===view.last_query_error?.message){await db.query('COMMIT');return;}
  if(!failure&&!view.last_query_error){await db.query('COMMIT');return;}
  await db.query('UPDATE dashboard_views SET last_query_error=$2 WHERE id=$1',[viewId,failure?{...failure,at:new Date().toISOString()}:null]);
  const message=failure?'Dashboard display request failed.\n\n'+failure.message+'\n\nThe dashboard has not been updated for this request. Previously published calculation results are preserved; this is not a new calculation failure. The error is available to the agent for the next request.\n\nDiagnostic: '+failure.code:'The dashboard data request recovered: its returned data now passes the view validation. No new calculation was run.';
  await db.query("INSERT INTO conversation_messages(conversation_id,role,content,dashboard_view_id) VALUES($1,'assistant',$2,$3)",[view.conversation_id,message,viewId]);
  await db.query('COMMIT');
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

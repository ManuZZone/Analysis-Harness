import {analytics} from './analytics-store';
import {api} from './workflow-builder';

export async function executionFailure(run,execution){
 if(execution.status==='canceled')return 'Execution stopped. No new result was published.';
 const detail=await api('/executions/'+encodeURIComponent(execution.id)+'?includeData=true').catch(()=>null);
 const name=detail?.data?.resultData?.lastNodeExecuted;
 const node=run.blueprint.workflow.nodes.find(item=>item.name===name);
 const check=node?.name.match(/^Require check (\d+)$/);
 const label=check?run.blueprint.workflow.nodes.find(item=>item.name.startsWith('Check '+check[1]+' · '))?.name:node?.name;
 const error=detail?.data?.resultData?.error;
 const reason=String(error?.cause?.code||error?.code||'');
 const known={'53100':'The database ran out of space. Free capacity before retrying.', '57014':'The database query was cancelled or timed out. Review its query plan before retrying.', '42501':'The database role lacks a required permission.', '23505':'A uniqueness check failed; inspect duplicate keys before retrying.', ECONNRESET:'The database connection was reset.', ECONNREFUSED:'The database refused the connection.', ETIMEDOUT:'The database connection timed out.'};
 const explanation=check?'Reconciliation did not pass. Review the calculation before retrying.':Object.hasOwn(known,reason)?known[reason]:'Inspect the failed step in Calculation details before retrying.';
 return 'n8n execution '+execution.id+' '+execution.status+(label?' at '+label:'')+'. '+explanation+' No new result was published.';
}
export async function recordRunMessage(runId){
 let run=(await analytics.query(`SELECT r.id,r.status,r.error,r.execution_id,r.approved_at,r.blueprint,r.scheduled,p.conversation_id,p.definition->>'title' AS title,
 EXISTS(SELECT 1 FROM analysis_publication WHERE run_id=r.id) AS published
 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.id=$1`,[runId])).rows[0];
 if(!run)return;
 if((await analytics.query('SELECT 1 FROM conversation_messages WHERE analysis_run_id=$1 AND analysis_status=$2',[runId,run.status])).rowCount)return;
 if(run.status==='failed'&&run.execution_id&&run.error?.startsWith('n8n execution ')&&!run.error.includes(' at ')){
  const [details]=await Promise.allSettled([executionFailure(run,{id:run.execution_id,status:'error'})]);
  if(details.status==='fulfilled'){await analytics.query("UPDATE analysis_runs SET error=$2 WHERE id=$1 AND status='failed'",[runId,details.value]);run.error=details.value;}
 }
 const outcome={
  review:'The calculation is ready for review. No execution has started. Would you like to run it now? Review the calculation, then choose Approve & run. Approving this run does not enable a schedule.',
  starting:run.scheduled?'Starting a scheduled run of the approved calculation.':'Starting the approved calculation. The HTML preview is not a calculated result yet.',
  running:'The approved calculation is running. Publication requires a valid result on the reviewed snapshot. You can close the dashboard panel; the server continues monitoring this run.',
  succeeded:(run.published?'The calculation completed and its results were published. Results are available in the dashboard panel.':'The calculation completed. A newer published result is retained.')+''+(run.scheduled?'':'\n\nTo run automatically, save an interval in the Scheduling tab. Scheduling does not refresh the source snapshot.'),
  failed:run.error==='Execution stopped. No new result was published.'?'The execution was stopped. Any previous published result is retained. You can now revise the calculation in chat.':(run.approved_at?'The calculation failed.':'Calculation preparation failed; no workflow execution was started.')+' No new results were published; any previous complete result is retained. '+(run.error?.startsWith('n8n execution ')?run.error:'The recorded error is available under Calculation details in the side panel.')+'\n\nThe cause must be reviewed before retrying. Any corrected calculation requires a new review and explicit approval.'
 }[run.status];
 if(!outcome)return;
 await analytics.query(`WITH current_run AS (SELECT id FROM analysis_runs WHERE id=$3 AND status=$4 FOR UPDATE)
 INSERT INTO conversation_messages(conversation_id,role,content,analysis_run_id,analysis_status)
 SELECT $1,'assistant',$2,$3,$4 FROM current_run ON CONFLICT(analysis_run_id,analysis_status) WHERE analysis_run_id IS NOT NULL DO NOTHING`,[run.conversation_id,run.title+'\n\n'+outcome,run.id,run.status]);
}

import {analytics} from './analytics-store';
import {reviewAnalysis,runAnalysis} from './analyses';
import {requireStableSource,sourceRefreshStatus} from './source-refresh';

async function scheduleContext(db,packageId){
 const row=(await db.query(
  `SELECT requested.conversation_id,c.archived_at,scheduled.package_id,scheduled.interval_hours,left(scheduled.daily_time::text,5) AS daily_time,scheduled.time_zone,scheduled.next_at,scheduled.last_error,
    CASE WHEN r.status='succeeded' AND r.approved_at IS NOT NULL AND published.calculation_hash=requested.calculation_hash THEN published.id END AS eligible_package,
    latest.status AS last_status,latest.error AS last_run_error,latest.finished_at AS last_finished_at,
    scheduled_package.calculation_hash AS scheduled_hash,published.calculation_hash AS published_hash,
    to_jsonb(latest_view) AS latest_view
   FROM analysis_packages requested JOIN conversations c ON c.id=requested.conversation_id
   LEFT JOIN analysis_publication pub ON pub.conversation_id=c.id
   LEFT JOIN analysis_runs r ON r.id=pub.run_id LEFT JOIN analysis_packages published ON published.id=r.package_id
   LEFT JOIN analysis_schedules scheduled ON scheduled.conversation_id=c.id
   LEFT JOIN analysis_packages scheduled_package ON scheduled_package.id=scheduled.package_id
   LEFT JOIN LATERAL (SELECT r2.status,r2.error,r2.finished_at FROM analysis_runs r2 WHERE r2.package_id=scheduled.package_id AND r2.scheduled ORDER BY r2.created_at DESC,r2.id DESC LIMIT 1) latest ON true
   LEFT JOIN LATERAL (SELECT v.id,v.agent_job_id,v.created_at,v.definition->>'title' AS title,v.approved_at,r3.scheduled FROM dashboard_views v LEFT JOIN analysis_runs r3 ON r3.id=v.run_id WHERE v.conversation_id=c.id ORDER BY v.created_at DESC,v.id DESC LIMIT 1) latest_view ON true
   WHERE requested.id=$1 AND c.deleted_at IS NULL AND c.deleting_at IS NULL`,[packageId])).rows[0];
 if(!row)throw Error('Conversation unavailable.');
 return row;
}
export async function getAnalysisSchedule(packageId){
 const row=await scheduleContext(analytics,packageId);
 return {eligible:Boolean(row.eligible_package&&!row.archived_at),intervalHours:row.interval_hours,dailyTime:row.daily_time,timeZone:row.time_zone,nextRunAt:row.next_at,lastError:row.last_error||row.last_run_error,lastStatus:row.last_status,lastFinishedAt:row.last_finished_at,paused:Boolean(row.archived_at&&row.interval_hours),needsApproval:Boolean(row.interval_hours&&row.scheduled_hash!==row.published_hash),latestView:row.latest_view};
}
export async function withAnalysisLock(db,conversationId,work){
 const key='conversation:'+conversationId;
 await db.query('SELECT pg_advisory_lock(hashtext($1))',[key]);
 try{return await work();}finally{await db.query('SELECT pg_advisory_unlock(hashtext($1))',[key]);}
}
export async function saveAnalysisSchedule(packageId,{intervalHours,dailyTime=null,timeZone=null}){
 if(dailyTime!==null){
  if(intervalHours!==undefined||typeof dailyTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(dailyTime)||typeof timeZone!=='string'||!timeZone||timeZone.length>100)throw Error('Choose a valid daily time and time zone.');
  try{new Intl.DateTimeFormat('en',{timeZone});}catch{throw Error('Unknown time zone.');}
  intervalHours=24;
 }else if(timeZone!==null)throw Error('Choose a daily time.');
 if(intervalHours!==null&&(!Number.isInteger(intervalHours)||intervalHours<1||intervalHours>2147483647))throw Error('Enter a positive whole number of hours.');
 const db=await analytics.connect();
 try{
  const context=await scheduleContext(db,packageId);
  await withAnalysisLock(db,context.conversation_id,async()=>{
   const row=await scheduleContext(db,packageId);
   if(intervalHours===null){await db.query('DELETE FROM analysis_schedules WHERE conversation_id=$1',[row.conversation_id]);return;}
   if(!row.eligible_package||row.archived_at)throw Error('Complete an approved run of this calculation before enabling a schedule.');
   await db.query(`INSERT INTO analysis_schedules(conversation_id,package_id,interval_hours,daily_time,time_zone,next_at)
    VALUES($1,$2,$3,$4::time,$5,coalesce(analysis_next_daily($4::time,$5,now()),now()+make_interval(hours=>$3))) ON CONFLICT(conversation_id) DO UPDATE
    SET package_id=EXCLUDED.package_id,interval_hours=EXCLUDED.interval_hours,daily_time=EXCLUDED.daily_time,time_zone=EXCLUDED.time_zone,next_at=EXCLUDED.next_at,last_error=NULL`,[row.conversation_id,row.eligible_package,intervalHours,dailyTime,timeZone]);
  });
 }finally{db.release();}
 return getAnalysisSchedule(packageId);
}
export async function launchDueAnalysisSchedule(db){
 const due=(await db.query(`SELECT s.conversation_id FROM analysis_schedules s JOIN conversations c ON c.id=s.conversation_id
  WHERE s.next_at<=now() AND c.archived_at IS NULL AND c.deleted_at IS NULL AND c.deleting_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM harness_jobs h WHERE h.conversation_id=c.id AND h.handled_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=c.id AND r.status IN ('preparing','starting','running'))
  ORDER BY s.next_at LIMIT 1`)).rows[0];
 if(!due)return;
 await withAnalysisLock(db,due.conversation_id,async()=>{
  const row=(await db.query(`SELECT s.*, scheduled.calculation_hash AS approved_hash, published.calculation_hash AS current_hash
   FROM analysis_schedules s JOIN conversations c ON c.id=s.conversation_id JOIN analysis_packages scheduled ON scheduled.id=s.package_id
   LEFT JOIN analysis_publication pub ON pub.conversation_id=c.id LEFT JOIN analysis_runs recent ON recent.id=pub.run_id
   LEFT JOIN analysis_packages published ON published.id=recent.package_id
   WHERE s.conversation_id=$1 AND s.next_at<=now() AND c.archived_at IS NULL AND c.deleted_at IS NULL AND c.deleting_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM harness_jobs h WHERE h.conversation_id=c.id AND h.handled_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=c.id AND r.status IN ('preparing','starting','running'))`,[due.conversation_id])).rows[0];
  if(!row||(await sourceRefreshStatus()).running)return;
  await db.query('UPDATE analysis_schedules SET next_at=coalesce(analysis_next_daily(daily_time,time_zone,now()),now()+make_interval(hours=>interval_hours)),last_error=NULL WHERE conversation_id=$1',[row.conversation_id]);
  let runId;
  try{
   if(row.approved_hash!==row.current_hash)throw Error('The published calculation changed. Save the schedule for the new approved calculation.');
   await requireStableSource();
   ({runId}=await reviewAnalysis(row.package_id,{scheduled:true}));
   await runAnalysis(row.package_id,runId);
  }catch(error){
   if(runId)await db.query("UPDATE analysis_runs SET status='failed',finished_at=now(),error=$2 WHERE id=$1 AND status='review'",[runId,error.message]);
   await db.query('UPDATE analysis_schedules SET last_error=$2 WHERE conversation_id=$1',[row.conversation_id,error.message]);
  }
 });
}

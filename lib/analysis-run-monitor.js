import {analytics} from './analytics-store';
import {cleanupFailedMarts} from './failed-mart-cleanup';
import {refreshRun,reviewAnalysis} from './analyses';
import {recordRunMessage} from './analysis-run-messages';
import {launchDueAnalysisSchedule} from './analysis-scheduling';

export function startAnalysisRunMonitor(){
 if(globalThis.workspaceRunMonitorStarted)return;
 globalThis.workspaceRunMonitorStarted=true;let lastCleanup=0;
 async function poll(){
  let db,locked=false;
  try{
   db=await analytics.connect();
   locked=(await db.query("SELECT pg_try_advisory_lock(hashtext('workspace-approved-run-monitor')) AS locked")).rows[0].locked;
   if(locked){
    await db.query("UPDATE analysis_runs SET status='failed',finished_at=now(),error='Scheduled preparation was interrupted before dispatch.' WHERE scheduled AND status IN ('preparing','review')");
    const drafts=(await db.query(`SELECT p.id FROM analysis_packages p
     WHERE p.id=(SELECT latest.id FROM analysis_packages latest WHERE latest.conversation_id=p.conversation_id ORDER BY latest.created_at DESC,latest.id DESC LIMIT 1)
     AND NOT EXISTS(SELECT 1 FROM analysis_runs r WHERE r.package_id=p.id)
     AND NOT EXISTS(SELECT 1 FROM analysis_publication pub JOIN analysis_runs r ON r.id=pub.run_id JOIN analysis_packages original ON original.id=r.package_id WHERE pub.conversation_id=p.conversation_id AND original.calculation_hash=p.calculation_hash)`)).rows;
    for(const draft of drafts){
     try{await reviewAnalysis(draft.id);}catch{console.error('Calculation preparation failed; no execution was authorized.',draft.id);}
     const run=(await db.query('SELECT id FROM analysis_runs WHERE package_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[draft.id])).rows[0];
     if(run)await recordRunMessage(run.id);
    }
    const runs=(await db.query(`SELECT r.* FROM analysis_runs r WHERE r.approved_at IS NOT NULL AND
     (r.status IN ('starting','running') OR
      (r.status IN ('succeeded','failed') AND EXISTS(SELECT 1 FROM conversation_messages m WHERE m.analysis_run_id=r.id)
       AND NOT EXISTS(SELECT 1 FROM conversation_messages m WHERE m.analysis_run_id=r.id AND m.analysis_status=r.status)))`)).rows;
    for(const run of runs){
     try{await refreshRun(run);await recordRunMessage(run.id);}
     catch{console.error('Approved analysis run monitoring could not complete; the saved state will be checked again.',run.id);}
    }
    await launchDueAnalysisSchedule(db);
    if(Date.now()-lastCleanup>=60000){lastCleanup=Date.now();await cleanupFailedMarts(db);}
   }
  }catch{console.error('Approved analysis run monitor is temporarily unavailable.');}
  finally{
   if(db){let broken=false;try{if(locked)await db.query("SELECT pg_advisory_unlock(hashtext('workspace-approved-run-monitor'))");}catch{broken=true;}finally{db.release(broken);}}
   setTimeout(poll,2000).unref();
  }
 }
 void poll();
}

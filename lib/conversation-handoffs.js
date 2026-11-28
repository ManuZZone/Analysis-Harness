import {analytics} from './analytics-store';
import {requireUser} from './auth';
import {requireOwnership} from './ownership';

export async function transferRecipients(id){
 const user=await requireUser();await requireOwnership(user,'conversations',id);
 return (await analytics.query('SELECT id,email FROM app_users WHERE id<>$1 AND subject IS NOT NULL AND issuer=$2 ORDER BY email',[user.id,user.issuer||process.env.OIDC_ISSUER])).rows;
}
export async function transferConversation(id,recipientId){
 const user=await requireUser(),db=await analytics.connect();
 try{
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['conversation:'+id]);
  const row=(await db.query('SELECT owner_id FROM conversations WHERE id=$1 AND deleted_at IS NULL AND deleting_at IS NULL FOR UPDATE',[id])).rows[0];
  if(row?.owner_id!==user.id)throw Error('Conversation unavailable.');
  const target=(await db.query('SELECT id FROM app_users WHERE id=$1 AND id<>$2 AND subject IS NOT NULL AND issuer=$3',[recipientId,user.id,process.env.OIDC_ISSUER])).rows[0];
  if(!target)throw Error('Select another signed-in workspace member.');
  const {rows:[guards]}=await db.query(`SELECT EXISTS(SELECT FROM harness_jobs WHERE conversation_id=$1 AND handled_at IS NULL) OR EXISTS(SELECT FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE p.conversation_id=$1 AND r.status IN ('preparing','starting','running')) AS active,
   EXISTS(SELECT FROM analysis_schedules WHERE conversation_id=$1) AS scheduled,
   EXISTS(SELECT FROM dashboard_pins pin JOIN dashboard_views v ON v.id=pin.view_id OR v.id=pin.current_view_id WHERE v.conversation_id=$1) AS pinned,
   EXISTS(SELECT FROM dashboard_views v JOIN analysis_runs r ON r.id=v.run_id JOIN analysis_packages p ON p.id=r.package_id WHERE v.conversation_id<>p.conversation_id AND $1 IN (v.conversation_id,p.conversation_id)) AS linked`,[id]);
  if(guards.active)throw Error('Wait for the current activity to finish before assigning this chat.');
  if(guards.pinned)throw Error('Unpin the shared dashboard before assigning this chat privately.');
  if(guards.linked)throw Error('This analysis shares a result with another chat and cannot be transferred independently.');
  await db.query('INSERT INTO conversation_handoffs(conversation_id,from_owner,to_owner) VALUES($1,$2,$3)',[id,user.id,target.id]);
  await db.query('UPDATE conversations SET owner_id=$2,archived_at=CASE WHEN $3 THEN archived_at ELSE NULL END WHERE id=$1',[id,target.id,guards.scheduled]);await db.query('COMMIT');return {transferred:true};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

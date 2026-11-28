import {analytics} from './analytics-store';
import {requireUser} from './auth';
import {requireOwnership} from './ownership';

export async function listPinnedDashboards(){
 await requireUser();
 return (await analytics.query("SELECT p.public_id AS id,v.definition->>'title' AS title,split_part(u.email,'@',1) AS author,p.created_at,COALESCE(current_run.snapshot,r.snapshot)->>'snapshot_at' AS snapshot_at FROM dashboard_pins p JOIN dashboard_views v ON v.id=COALESCE(p.current_view_id,p.view_id) JOIN conversations c ON c.id=v.conversation_id AND c.owner_id=p.owner_id JOIN app_users u ON u.id=c.owner_id JOIN analysis_runs r ON r.id=v.run_id JOIN analysis_packages original ON original.id=r.package_id LEFT JOIN LATERAL (SELECT cur.snapshot FROM analysis_publication pub JOIN analysis_runs cur ON cur.id=pub.run_id JOIN analysis_packages pack ON pack.id=cur.package_id WHERE pub.conversation_id=original.conversation_id AND pack.calculation_hash=original.calculation_hash AND cur.status='succeeded') current_run ON true WHERE c.deleted_at IS NULL AND c.deleting_at IS NULL AND v.approved_at IS NOT NULL AND r.status='succeeded' ORDER BY p.created_at DESC")).rows;
}
export async function pinDashboard(id,pinned){
 const user=await requireUser();await requireOwnership(user,'dashboard-views',id);
 let pinId=null;
 if(pinned){
  const result=await analytics.query('INSERT INTO dashboard_pins(view_id,owner_id) SELECT v.id,$2 FROM dashboard_views v JOIN analysis_runs r ON r.id=v.run_id WHERE v.id=$1 AND v.approved_at IS NOT NULL AND r.status=\'succeeded\' AND NOT EXISTS(SELECT 1 FROM dashboard_pins p WHERE COALESCE(p.current_view_id,p.view_id)=v.id) ON CONFLICT(view_id) DO NOTHING RETURNING public_id',[id,user.id]);
  pinId=result.rows[0]?.public_id||(await analytics.query('SELECT public_id FROM dashboard_pins WHERE COALESCE(current_view_id,view_id)=$1 AND owner_id=$2',[id,user.id])).rows[0]?.public_id;
  if(!pinId)throw Error('Approve a calculated dashboard before pinning it.');
 }else await analytics.query('DELETE FROM dashboard_pins WHERE (view_id=$1 OR current_view_id=$1) AND owner_id=$2',[id,user.id]);
 return {pinned,pinId};
}

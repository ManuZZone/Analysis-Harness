import {analytics} from './analytics-store';
import {currentUser} from './auth';

const resources={
 conversations:'SELECT owner_id FROM conversations WHERE id=$1',
 terminal:'SELECT owner_id FROM conversations WHERE id=$1 AND deleted_at IS NULL AND deleting_at IS NULL',
 builder:'SELECT c.owner_id FROM plans p JOIN conversations c ON c.id=p.conversation_id WHERE p.id=$1',
 analyses:'SELECT c.owner_id FROM analysis_packages p JOIN conversations c ON c.id=p.conversation_id WHERE p.id=$1',
 'dashboard-views':'SELECT c.owner_id FROM dashboard_views v JOIN conversations c ON c.id=v.conversation_id WHERE v.id=$1 AND c.deleted_at IS NULL AND c.deleting_at IS NULL',
 harness:'SELECT c.owner_id FROM harness_jobs j JOIN conversations c ON c.id=j.conversation_id WHERE j.id=$1 AND NOT EXISTS (SELECT FROM conversation_handoffs t WHERE t.conversation_id=c.id AND t.transferred_at>=j.handled_at)',
 artifacts:'SELECT c.owner_id FROM conversation_artifacts a JOIN conversations c ON c.id=a.conversation_id WHERE a.id=$1',
 attachments:'SELECT c.owner_id FROM message_attachments a JOIN conversation_messages m ON m.id=a.message_id JOIN conversations c ON c.id=m.conversation_id WHERE a.id=$1'
};
export async function ownsResource(user,kind,id){
 if(!resources[kind]||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))return false;
 const row=(await analytics.query(resources[kind],[id])).rows[0];
 return row?.owner_id===user.id;
}
export async function requireOwnership(user,kind,id){if(!await ownsResource(user,kind,id))throw Error('Resource not found.');}
export async function canReadDashboard(user,id){
 if(await ownsResource(user,'dashboard-views',id))return true;
 if(!/^[0-9a-f-]{36}$/i.test(id))return false;
 return Boolean(await sharedDashboardRevision(id,false));
}
// A shared page uses a stable pin ID, while renderer and query requests use one concrete revision.
export async function sharedDashboardRevision(id,byPin=true){
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return null;
 return (await analytics.query(`SELECT pin.public_id AS pin_id,v.id FROM dashboard_pins pin
  JOIN dashboard_views v ON v.id=COALESCE(pin.current_view_id,pin.view_id)
  JOIN conversations c ON c.id=v.conversation_id JOIN analysis_runs r ON r.id=v.run_id
  WHERE ${byPin?'pin.public_id':'v.id'}=$1 AND pin.owner_id=c.owner_id AND v.approved_at IS NOT NULL
  AND r.status='succeeded' AND c.deleted_at IS NULL AND c.deleting_at IS NULL`,[id])).rows[0]||null;
}
export async function resourceAccess(kind,id,sharedRead=false){
 const user=await currentUser();
 if(!user)return Response.json({error:'Sign in to Analysis Harness.'},{status:401});
 if(!(sharedRead&&kind==='dashboard-views'?await canReadDashboard(user,id):await ownsResource(user,kind,id)))return Response.json({error:'Resource not found.'},{status:404});
 return null;
}

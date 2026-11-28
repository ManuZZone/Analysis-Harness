import {analytics} from './analytics-store';
import {currentUser} from './auth';
export const memberId=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export async function viewAsMembers(actor){
 if(!actor?.canViewAs)return [];
 return (await analytics.query('SELECT id,email FROM app_users WHERE issuer=$1 AND subject IS NOT NULL AND id<>$2 ORDER BY email',[process.env.OIDC_ISSUER,actor.id])).rows;
}
export async function viewAsContext(id){
 const actor=await currentUser();if(!actor?.canViewAs||!memberId(id)||id===actor.id)return null;
 const {rows:[member]}=await analytics.query('SELECT id,email FROM app_users WHERE issuer=$1 AND subject IS NOT NULL AND id=$2',[process.env.OIDC_ISSUER,id]);return member?{actor,member}:null;
}
export async function observedWorkspace(member,chat){
 const db=await analytics.connect();try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const chats=(await db.query(`SELECT c.id,coalesce(c.custom_title,c.title) AS title,c.archived_at,v.id AS view_id FROM conversations c LEFT JOIN LATERAL(SELECT id,approved_at,run_id FROM dashboard_views WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1)v ON v.approved_at IS NOT NULL AND v.run_id IS NOT NULL WHERE c.owner_id=$1 AND c.deleted_at IS NULL AND c.deleting_at IS NULL ORDER BY c.archived_at NULLS FIRST,c.created_at DESC`,[member])).rows;
  const selected=chats.find(c=>c.id===chat)||null;
  const messages=selected?(await db.query('SELECT m.id,m.role,m.content FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.id=$1 AND c.owner_id=$2 AND c.deleted_at IS NULL AND c.deleting_at IS NULL ORDER BY m.id',[selected.id,member])).rows:[];
  await db.query('COMMIT');return {chats,selected,messages};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}

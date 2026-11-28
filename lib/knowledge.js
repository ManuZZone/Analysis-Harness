import {analytics} from './analytics-store';
import {requireUser} from './auth';

export async function listKnowledge(){
 const user=await requireUser();
 return (await analytics.query('SELECT id,title,content,updated_at,archived_at FROM knowledge_entries WHERE owner_id=$1 ORDER BY title,id',[user.id])).rows;
}
export async function saveKnowledge({id,title,content}){
 const user=await requireUser();
 if(typeof title!=='string'||!title.trim()||typeof content!=='string'||!content.trim())throw Error('Title and content are required.');
 const result=id
  ?await analytics.query('UPDATE knowledge_entries SET title=$3,content=$4,updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id,title,content,updated_at,archived_at',[id,user.id,title.trim(),content.trim()])
  :await analytics.query('INSERT INTO knowledge_entries(owner_id,title,content) VALUES($1,$2,$3) RETURNING id,title,content,updated_at,archived_at',[user.id,title.trim(),content.trim()]);
 if(!result.rowCount)throw Error('Knowledge entry not found.');
 return result.rows[0];
}
export async function setKnowledgeArchived(id,archived){
 const user=await requireUser();
 const result=await analytics.query(`UPDATE knowledge_entries SET archived_at=CASE WHEN $3::boolean THEN now() ELSE NULL END,updated_at=now()
  WHERE id=$1 AND owner_id=$2 RETURNING id,title,content,updated_at,archived_at`,[id,user.id,archived]);
 if(!result.rowCount)throw Error('Knowledge entry not found.');
 return result.rows[0];
}
export async function deleteKnowledge(id){
 const user=await requireUser();
 const result=await analytics.query('DELETE FROM knowledge_entries WHERE id=$1 AND owner_id=$2 RETURNING id',[id,user.id]);
 if(!result.rowCount)throw Error('Knowledge entry not found.');
 return {deleted:true};
}
export async function knowledgeForConversation(conversationId){
 return (await analytics.query('SELECT k.id,k.title,k.content,k.updated_at FROM knowledge_entries k JOIN conversations c ON c.owner_id=k.owner_id WHERE c.id=$1 AND k.archived_at IS NULL AND c.deleted_at IS NULL AND c.deleting_at IS NULL ORDER BY k.title,k.id',[conversationId])).rows;
}

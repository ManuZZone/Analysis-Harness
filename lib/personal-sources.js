import {analytics} from './analytics-store';
import {requireUser} from './auth';

export const maxSourceSize=100_000_000;
export const sourcePartSize=4*1024*1024;
const columns='id,name,size,created_at';
export async function listSources(){
 const user=await requireUser();
 return (await analytics.query('SELECT '+columns+' FROM personal_sources WHERE owner_id=$1 AND ready_at IS NOT NULL ORDER BY created_at DESC,id',[user.id])).rows;
}
export async function beginSource(user,name,size){
 if(typeof name!=='string'||!name.trim()||name.length>255||/[\u0000-\u001f\u007f/\\]/u.test(name))throw Error('Choose a file with a valid name.');
 if(!Number.isSafeInteger(size)||size<1||size>maxSourceSize)throw Error('Choose a non-empty file of up to 100 MB.');
 return (await analytics.query('INSERT INTO personal_sources(owner_id,name,size) VALUES($1,$2,$3) RETURNING '+columns,[user.id,name,size])).rows[0];
}
export async function appendSource(user,id,offset,data){
 const db=await analytics.connect();
 try{
  await db.query('BEGIN');
  const entry=(await db.query('SELECT '+columns+',received FROM personal_sources WHERE id=$1 AND owner_id=$2 AND ready_at IS NULL FOR UPDATE',[id,user.id])).rows[0];
  if(!entry)throw Error('Upload not found.');
  if(entry.received!==offset||data.length!==Math.min(sourcePartSize,entry.size-offset))throw Error('Unexpected file chunk. Start the upload again.');
  const received=offset+data.length, complete=received===entry.size;
  await db.query('INSERT INTO personal_source_parts(source_id,byte_offset,data) VALUES($1,$2,$3)',[id,offset,data]);
  await db.query('UPDATE personal_sources SET received=$3,ready_at=CASE WHEN $4 THEN now() END WHERE id=$1 AND owner_id=$2',[id,user.id,received,complete]);
  await db.query('COMMIT');
  const {received:ignored,...source}=entry;
  return {received,source:complete?source:null};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
export async function ownedSourcePart(user,id,offset){
 return (await analytics.query('SELECT s.size,p.data FROM personal_sources s JOIN personal_source_parts p ON p.source_id=s.id AND p.byte_offset=$3 WHERE s.id=$1 AND s.owner_id=$2 AND s.ready_at IS NOT NULL',[id,user.id,offset])).rows[0];
}
export async function abortSource(user,id){
 await analytics.query('DELETE FROM personal_sources WHERE id=$1 AND owner_id=$2 AND ready_at IS NULL',[id,user.id]);
}
export async function deleteSource(user,id){
 const result=await analytics.query('DELETE FROM personal_sources WHERE id=$1 AND owner_id=$2 AND ready_at IS NOT NULL',[id,user.id]);
 return result.rowCount===1;
}
export async function sourcesForConversation(id){
 return (await analytics.query(`SELECT s.id,s.name,s.size FROM personal_sources s JOIN conversations c ON c.owner_id=s.owner_id
  WHERE c.id=$1 AND c.deleted_at IS NULL AND c.deleting_at IS NULL AND s.ready_at IS NOT NULL ORDER BY s.created_at,s.id`,[id])).rows;
}
export async function sourcePartForConversation(conversationId,id,offset){
 const row=(await analytics.query(`SELECT p.data FROM personal_source_parts p JOIN personal_sources s ON s.id=p.source_id
  JOIN conversations c ON c.owner_id=s.owner_id WHERE c.id=$1 AND s.id=$2 AND p.byte_offset=$3 AND s.ready_at IS NOT NULL
  AND c.deleted_at IS NULL AND c.deleting_at IS NULL`,[conversationId,id,offset])).rows[0];
 if(!row)throw Error('A private source changed while the agent was starting.');
 return row.data;
}

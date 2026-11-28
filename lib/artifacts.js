import {createHash,randomUUID} from 'node:crypto';
import {mediaType} from './chat-file-types.mjs';
import {analytics} from './analytics-store';

export async function saveArtifacts(db,conversationId,jobId,artifacts=[]){
 await db.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[conversationId]);
 await db.query('DELETE FROM conversation_artifacts WHERE conversation_id=$1 AND NOT(path=ANY($2::text[]))',[conversationId,artifacts.map(a=>a.path)]);
 for(const artifact of artifacts){
  if(!['dashboard','workflow','sql','document','renderer','analysis'].includes(artifact.kind)||typeof artifact.content!=='string'||typeof artifact.path!=='string'||typeof artifact.title!=='string')throw new Error('Invalid generated artifact.');
  const binary=artifact.kind==='document'&&artifact.encoding==='base64';
  const bytes=Buffer.from(artifact.content,binary?'base64':'utf8');
  const mime=binary?mediaType(bytes,artifact.path):null;
  const sha256=createHash('sha256').update(bytes).digest('hex');
  await db.query('INSERT INTO conversation_artifacts(id,conversation_id,agent_job_id,path,title,kind,content,sha256,binary_mime) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(conversation_id,path) DO UPDATE SET agent_job_id=EXCLUDED.agent_job_id,title=EXCLUDED.title,kind=EXCLUDED.kind,content=EXCLUDED.content,binary_mime=EXCLUDED.binary_mime,sha256=EXCLUDED.sha256,created_at=now() WHERE (conversation_artifacts.sha256,conversation_artifacts.title,conversation_artifacts.kind) IS DISTINCT FROM (EXCLUDED.sha256,EXCLUDED.title,EXCLUDED.kind)',[randomUUID(),conversationId,jobId,artifact.path,artifact.title,artifact.kind,artifact.content,sha256,mime]);
 }
}
export async function listArtifacts(conversationId){
 return (await analytics.query('SELECT id,agent_job_id,path,title,kind,sha256,binary_mime,created_at FROM conversation_artifacts WHERE conversation_id=$1 ORDER BY created_at,id',[conversationId])).rows;
}
export async function getArtifact(id){
 const artifact=(await analytics.query('SELECT * FROM conversation_artifacts WHERE id=$1',[id])).rows[0];
 if(!artifact)throw new Error('Artifact not found.');
 return artifact;
}

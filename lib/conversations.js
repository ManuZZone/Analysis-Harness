import {randomUUID} from 'node:crypto';
import {requireUser} from './auth';
import {requireOwnership} from './ownership';
import {listArtifacts} from './artifacts';
import {analysisContext,listAnalyses} from './analyses';
import {listDashboardViews} from './dashboard-views';
import {analytics} from './analytics-store';
import {mediaType} from './chat-file-types.mjs';

export async function listConversations(){
 const user=await requireUser();
 return (await analytics.query(`SELECT c.id,COALESCE(c.custom_title,c.title) AS title,c.created_at,c.archived_at,c.deleting_at,dv.id AS dashboard_view_id,dv.approved_at AS dashboard_view_approved_at,p.id AS plan_id,p.workflow_id,p.published_at,r.published_at AS refreshed_at,ga.id AS analysis_id,gr.status AS analysis_status,ARRAY(SELECT h.id FROM harness_jobs h WHERE h.conversation_id=c.id AND h.handled_at IS NULL) AS agent_job_ids,EXISTS(SELECT 1 FROM analysis_publication ap JOIN analysis_runs ar ON ar.id=ap.run_id JOIN analysis_packages av ON av.id=ar.package_id WHERE ap.conversation_id=c.id AND av.calculation_hash=ga.calculation_hash) AS analysis_calculated
 FROM conversations c
 LEFT JOIN LATERAL (SELECT id,approved_at FROM dashboard_views WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) dv ON true
 LEFT JOIN LATERAL (SELECT * FROM plans WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) p ON true
 LEFT JOIN publication pub ON pub.plan_id=p.id LEFT JOIN runs r ON r.id=pub.run_id
 LEFT JOIN LATERAL (SELECT id,calculation_hash FROM analysis_packages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) ga ON true
 LEFT JOIN LATERAL (SELECT status FROM analysis_runs WHERE package_id=ga.id ORDER BY created_at DESC,id DESC LIMIT 1) gr ON true
 WHERE c.owner_id=$1 AND c.deleted_at IS NULL
 ORDER BY COALESCE((SELECT max(id) FROM conversation_messages WHERE conversation_id=c.id),0) DESC,c.created_at DESC`,[user.id])).rows;
}
export async function getConversation(id){
 await requireOwnership(await requireUser(),'conversations',id);
 const stored=(await analytics.query('SELECT * FROM conversations WHERE id=$1',[id])).rows[0];
 if(!stored||stored.deleted_at||stored.deleting_at)throw new Error('Conversation not found or being deleted.');
 const {custom_title,...conversation}=stored;
 conversation.title=custom_title??conversation.title;
 await analysisContext(id);
 const messages=(await analytics.query(`SELECT m.*,(SELECT package_id FROM analysis_runs WHERE id=m.analysis_run_id) AS analysis_package_id,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'mimeType',a.mime_type,'size',a.size) ORDER BY a.position) FROM message_attachments a WHERE a.message_id=m.id),'[]'::jsonb) AS attachments FROM conversation_messages m WHERE conversation_id=$1 ORDER BY id`,[id])).rows;
 const plans=(await analytics.query('SELECT * FROM plans WHERE conversation_id=$1 ORDER BY created_at,id',[id])).rows;
 const jobs=(await analytics.query('SELECT id,plan_id,result_plan_id,handled_at,error FROM harness_jobs WHERE conversation_id=$1 ORDER BY handled_at DESC NULLS FIRST',[id])).rows;
 return {conversation,messages,plans,jobs,artifacts:await listArtifacts(id),analyses:await listAnalyses(id),dashboardViews:await listDashboardViews(id)};
}
export async function renameConversation(id,title){
 if(typeof title!=='string'||!title.trim())throw Error('Enter a chat name.');
 const user=await requireUser();
 const {rows}=await analytics.query('UPDATE conversations SET custom_title=$2 WHERE id=$1 AND owner_id=$3 AND deleted_at IS NULL AND deleting_at IS NULL RETURNING custom_title AS title',[id,title.trim(),user.id]);
 if(!rows[0])throw Error('Conversation unavailable.');
 return rows[0];
}
export async function createConversation(title){
 const id=randomUUID(),user=await requireUser();
 await analytics.query('INSERT INTO conversations(id,title,owner_id) VALUES($1,$2,$3)',[id,title,user.id]);
 return id;
}
export async function saveMessage(conversationId,role,content,files=[]){
 const db=await analytics.connect();
 try{await db.query('BEGIN');
  const message=(await db.query('INSERT INTO conversation_messages(conversation_id,role,content) VALUES($1,$2,$3) RETURNING *',[conversationId,role,content])).rows[0];
  const attachments=[];
  for(const [position,file] of files.entries()){
   const data=Buffer.from(await file.arrayBuffer()),id=randomUUID(),name=file.name.split(/[\\/]/).pop()||'file';
   const mimeType=mediaType(data,name);
   await db.query('INSERT INTO message_attachments(id,message_id,position,name,mime_type,size,data) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,message.id,position,name,mimeType,data.length,data]);
   attachments.push({id,name,mimeType,size:data.length,data:data.toString('base64')});
  }
  await db.query('COMMIT');return {...message,attachments};
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

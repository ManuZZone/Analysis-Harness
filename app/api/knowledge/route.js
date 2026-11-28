import {authOrigin,requireUser} from '../../../lib/auth';
import {listKnowledge,saveKnowledge,deleteKnowledge,setKnowledgeArchived} from '../../../lib/knowledge';

export async function GET(){
 await requireUser();
 return Response.json({entries:await listKnowledge()},{headers:{'Cache-Control':'private, no-store'}});
}
export async function POST(request){
 await requireUser();
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{
  const body=await request.json();
  if(body.action==='save')return Response.json({entry:await saveKnowledge(body)});
  if(body.action==='archive'||body.action==='restore')return Response.json({entry:await setKnowledgeArchived(body.id,body.action==='archive')});
  if(body.action==='delete')return Response.json(await deleteKnowledge(body.id));
  return Response.json({error:'Unknown knowledge action.'},{status:400});
 }catch(error){return Response.json({error:error.message},{status:400});}
}

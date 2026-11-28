import {resourceAccess} from '../../../../lib/ownership';
import {chatFileResponse} from '../../../../lib/chat-file-response';
import {getArtifact} from '../../../../lib/artifacts';
export async function GET(request,{params}){const denied=await resourceAccess('artifacts',(await params).id);if(denied)return denied;
 try{
  const artifact=await getArtifact((await params).id);
  const search=new URL(request.url).searchParams;
  if(search.get('content')==='1'&&!artifact.binary_mime)return Response.json({id:artifact.id,path:artifact.path,title:artifact.title,kind:artifact.kind,content:artifact.content,sha256:artifact.sha256},{headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  return chatFileResponse(request,Buffer.from(artifact.content,artifact.binary_mime?'base64':'utf8'),artifact.path);
 }catch{return Response.json({error:'Artifact not found.'},{status:404});}
}

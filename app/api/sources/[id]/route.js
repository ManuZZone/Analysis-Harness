import {authOrigin,requireUser} from '../../../../lib/auth';
import {abortSource,appendSource,deleteSource,ownedSourcePart,sourcePartSize} from '../../../../lib/personal-sources';

import {imageMime} from '../../../../harness/image-mime.mjs';

const isId=id=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
async function readPart(body){
 if(!body)throw Error('The file chunk is empty.');
 const reader=body.getReader(),data=Buffer.alloc(sourcePartSize);
 let length=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   if(length+value.length>sourcePartSize){await reader.cancel();throw Error('File chunk too large.');}
   data.set(value,length);length+=value.length;
  }
  if(!length)throw Error('The file chunk is empty.');
  return data.subarray(0,length);
 }finally{reader.releaseLock();}
}
const denied=()=>Response.json({error:'Same-origin request required.'},{status:403});
const invalid=()=>Response.json({error:'Upload not found.'},{status:404});
export async function GET(request,{params}){
 const user=await requireUser(),{id}=await params;
 if(!isId(id))return invalid();
 const first=await ownedSourcePart(user,id,0);
 if(!first)return invalid();
 const mime=imageMime(first.data);
 if(!mime)return new Response(null,{status:415});
 let offset=0;
 const stream=new ReadableStream({async pull(controller){
  const part=offset===0?first:await ownedSourcePart(user,id,offset);
  if(!part)throw Error('Source no longer available.');
  offset+=part.data.length;controller.enqueue(part.data);
  if(offset===first.size)controller.close();
 }});
 return new Response(stream,{headers:{'Content-Type':mime,'Content-Length':String(first.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
export async function PUT(request,{params}){
 const user=await requireUser(),{id}=await params;
 if(request.headers.get('origin')!==authOrigin())return denied();
 if(!isId(id))return invalid();
 const value=new URL(request.url).searchParams.get('offset');
 const offset=value===null?NaN:Number(value);
 if(!Number.isSafeInteger(offset)||offset<0)return Response.json({error:'Invalid file offset.'},{status:400});
 try{return Response.json(await appendSource(user,id,offset,await readPart(request.body)));}
 catch(error){return Response.json({error:error.message},{status:400});}
}
export async function DELETE(request,{params}){
 const user=await requireUser(),{id}=await params;
 if(request.headers.get('origin')!==authOrigin())return denied();
 if(!isId(id))return invalid();
 if(new URL(request.url).searchParams.get('state')==='ready'){
  if(!await deleteSource(user,id))return Response.json({error:'Source not found.'},{status:404});
 }else await abortSource(user,id);
 return new Response(null,{status:204});
}

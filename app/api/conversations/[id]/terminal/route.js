import {authOrigin} from '../../../../../lib/auth';
import {resourceAccess} from '../../../../../lib/ownership';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(error,status)=>Response.json({error},{status,headers});
const endpoint=id=>(process.env.AGENT_URL||'http://agent:8080')+'/terminals/'+id;

async function authorize(request,id){
 const denied=await resourceAccess('terminal',id);if(denied)return denied;
 // A custom header prevents cross-site browser requests from opening a shell.
 const origin=request.headers.get('origin');
 if(request.headers.get('x-workspace-terminal')!=='1'||((origin||request.method==='POST')&&origin!==authOrigin()))return json('Same-origin request required.',403);
}
export async function GET(request,{params}){
 const {id}=await params,denied=await authorize(request,id);if(denied)return denied;
 try{
  const upstream=await fetch(endpoint(id),{cache:'no-store',redirect:'error',signal:request.signal});
  if(!upstream.ok)return json((await upstream.json()).detail||'Unable to open the terminal.',502);
  return new Response(upstream.body,{headers:{...headers,'Content-Type':'application/octet-stream','X-Accel-Buffering':'no','X-Terminal-Connection':upstream.headers.get('x-terminal-connection')}});
 }catch{return json('Could not open the chat terminal. Try reconnecting.',502);}
}
export async function POST(request,{params}){
 const {id}=await params,denied=await authorize(request,id);if(denied)return denied;
 try{
  const reader=request.body?.getReader();if(!reader)return json('Missing terminal input.',400);
  const parts=[];let size=0;
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>512*1024){await reader.cancel();return json('Terminal input is too large.',413);}parts.push(value);}
  const data=JSON.parse(Buffer.concat(parts).toString());
  const upstream=await fetch(endpoint(id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',redirect:'error',signal:request.signal});
  if(!upstream.ok)return json((await upstream.json()).detail||'Could not send terminal input.',409);
  return Response.json({ok:true},{headers});
 }catch(error){console.error('Chat terminal request failed:',error.name,error.cause?.code);return json('Could not send terminal input.',400);}
}

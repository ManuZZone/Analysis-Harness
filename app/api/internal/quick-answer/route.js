import {randomUUID} from 'node:crypto';
import {open,unlink} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {quickAnswer} from '../../../../lib/quick-answer';
import {SnapshotPlanError} from '../../../../lib/snapshot-query';
export async function POST(request){
 let file;
 try{
  const {job,args}=await request.json(),ticket=request.headers.get('x-quick-ticket');
  if(!args?.native||request.headers.get('accept')!=='application/x-ndjson')return Response.json(await quickAnswer(ticket,job,args),{headers:{'Cache-Control':'no-store'}});
  let size=0;
  const {snapshotAt}=await quickAnswer(ticket,job,args,async output=>{
   const name='/dev/shm/snapshot-'+randomUUID();file=await open(name,'wx+',0o600);await unlink(name);
   for await(const chunk of output){request.signal.throwIfAborted();let i=0;while(i<chunk.length){const {bytesWritten}=await file.write(chunk,i,chunk.length-i,size);if(!bytesWritten)throw Error('Incomplete temporary result.');size+=bytesWritten;i+=bytesWritten;}}
  });
  const headers={'Cache-Control':'no-store','Content-Type':'application/x-ndjson','Content-Length':String(size),'X-Snapshot-At':new Date(snapshotAt).toISOString()};
  if(!size)return new Response(null,{headers});
  const body=file.createReadStream({start:0,end:size-1,autoClose:true,signal:request.signal});file=null;
  return new Response(Readable.toWeb(body),{headers});
 }
 catch(e){return Response.json({error:e instanceof SnapshotPlanError?e.message:'The direct read could not be completed for this scope. No workflow was run.'},{status:400,headers:{'Cache-Control':'no-store'}});}
 finally{if(file)await file.close();}
}

import {open,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';

// One instance per execute() call; neither paths nor descriptors enter the chat workspace.
export function turnResults(){
 const files=new Map(),pending=new Set(),stop=new AbortController();
 const pageBytes=1024*1024;
 async function page({resultId,offset=0}){
  const entry=files.get(resultId);
  if(!entry||!Number.isSafeInteger(offset)||offset<0||offset>entry.size)throw Error('Use a result and byte offset from this turn.');
  const buf=Buffer.alloc(Math.min(pageBytes+1,entry.size-offset));
  let n=0;while(n<buf.length){const {bytesRead}=await entry.file.read(buf,n,buf.length-n,offset+n);if(!bytesRead)throw Error('Incomplete temporary result.');n+=bytesRead;}
  let end=Math.min(n,pageBytes),lines=0,last=0;
  for(let i=0;i<end;i++)if(buf[i]===10){last=i+1;if(++lines===250){end=last;break;}}
  if(last)end=last;
  else while(end<n&&(buf[end]&0xc0)===0x80)end--;
  const previous=Buffer.alloc(1);if(offset)await entry.file.read(previous,0,1,offset-1);
  const continuation=offset>0&&previous[0]!==10,fragment=continuation||(end>0&&buf[end-1]!==10);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,end));
  const nextOffset=offset+end<entry.size?offset+end:null;
  return {snapshotAt:entry.snapshotAt,resultId,nextOffset,...(fragment?{format:'ndjson-fragment',continuation,text}:{rows:text?text.trimEnd().split('\n').map(line=>JSON.parse(line)):[]})};
 }
 async function receive(body,snapshotAt,signal){
  const id=randomUUID(),name='/dev/shm/snapshot-'+id;
  const file=await open(name,'wx+',0o600);let retained=false;
  try{
   await unlink(name);const aborted=AbortSignal.any([signal,stop.signal]);aborted.throwIfAborted();
   let size=0;const input=Readable.fromWeb(body,{signal:aborted});
   for await(const chunk of input){let i=0;while(i<chunk.length){aborted.throwIfAborted();const {bytesWritten}=await file.write(chunk,i,chunk.length-i,size);if(!bytesWritten)throw Error('Unable to store temporary result.');size+=bytesWritten;i+=bytesWritten;}}
   aborted.throwIfAborted();files.set(id,{file,size,snapshotAt});const first=await page({resultId:id});
   if(first.nextOffset===null){delete first.resultId;return first;}
   retained=true;return first;
  }catch(e){if(e.code==='ENOSPC')throw Error('Temporary result storage is full; select fewer columns or aggregate the result. No partial result was returned.');throw e;}
  finally{if(!retained){files.delete(id);await file.close();}}
 }
 return {save(body,stamp,signal){const p=receive(body,stamp,signal);pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p;},page,async close(){stop.abort();await Promise.allSettled([...pending]);await Promise.all([...files.values()].map(({file})=>file.close()));files.clear();}};
}

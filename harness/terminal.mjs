import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {docker,isolation,sandboxImage} from './docker.mjs';

const active=new Map(),creating=new Map();
const containerName=id=>'analytics-terminal-'+id;
const headers={'Cache-Control':'no-store','Content-Type':'application/octet-stream','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff'};

async function attach(name,signal){
 const host=process.env.DOCKER_HOST||'unix:///var/run/docker.sock';
 if(!host.startsWith('unix:///'))throw Error('Terminal requires the local Docker socket.');
 return new Promise((resolve,reject)=>{
  const client=http.request({socketPath:host.slice(7),method:'POST',path:'/containers/'+name+'/attach?logs=1&stream=1&stdin=1&stdout=1&stderr=1',headers:{Connection:'Upgrade',Upgrade:'tcp'},signal});
  client.on('upgrade',(_response,socket,head)=>{socket.pause();resolve({socket,head});});
  client.on('response',response=>{response.resume();reject(Error('Docker rejected the terminal connection.'));});
  client.on('error',reject);client.end();
 });
}
async function ensureTerminal(id,prepare){
 if(creating.has(id))return creating.get(id);
 const launch=(async()=>{
  await prepare();
  const name=containerName(id),state=await docker(['inspect','--format','{{.State.Running}}',name]);
  if(state.code!==0){
   const result=await docker(['run','-dit','--init','--name',name,'--label','analytics-terminal=true','--log-driver','local','--log-opt','max-size=256k','--log-opt','max-file=2',...isolation(id,'256m','64'),'-e','TERM=xterm-256color','-e','PS1=workspace:\w\$ ',sandboxImage(),'bash','--noprofile','--norc','-i']);
   if(result.code)throw Error('Could not start the chat terminal.');
  }else if(state.stdout.toString().trim()!=='true'){
   const result=await docker(['start',name]);if(result.code)throw Error('Could not restart the chat terminal.');
  }
 })();
 creating.set(id,launch);
 try{await launch;}finally{creating.delete(id);}
}
export async function terminalStream(id,res,prepare){
 const previous=active.get(id),slot={token:randomUUID(),res,abort:new AbortController()};
 // Only one keyboard controls a chat's shell; a fresh tab takes over the connection.
 if(previous){previous.close();previous.res.end();}
 active.set(id,slot);
 const close=()=>{if(active.get(id)===slot)active.delete(id);slot.abort.abort();slot.socket?.destroy();if(res.headersSent)res.end();};
 slot.close=close;res.once('close',close);
 try{
  await ensureTerminal(id,prepare);
  if(slot.abort.signal.aborted)return;
  const {socket,head}=await attach(containerName(id),slot.abort.signal);slot.socket=socket;
  if(slot.abort.signal.aborted){socket.destroy();return;}
  socket.on('error',close);socket.on('end',close);socket.on('close',close);
  res.writeHead(200,{...headers,'X-Terminal-Connection':slot.token});
  // Send an invisible VT reset so the web proxy flushes headers even for a silent PTY.
  res.write('\x1b[0m');
  if(head.length)res.write(head);
  socket.pipe(res);
 }catch(error){close();if(!res.headersSent&&!res.destroyed)throw error;}
}
export async function terminalInput(id,{connection,input,cols,rows}={}){
 const slot=active.get(id);
 if(slot?.token!==connection||!slot?.socket||slot.socket.destroyed)throw Error('Terminal disconnected. Reconnect to continue.');
 if(input!==undefined){
  if(typeof input!=='string'||Buffer.byteLength(input)>65536||slot.socket.writableLength>65536)throw Error('Terminal input is too large.');
  await new Promise((resolve,reject)=>slot.socket.write(input,error=>error?reject(error):resolve()));
 }else{
  if(!Number.isSafeInteger(cols)||cols<2||cols>500||!Number.isSafeInteger(rows)||rows<2||rows>200)throw Error('Invalid terminal dimensions.');
  const host=process.env.DOCKER_HOST||'unix:///var/run/docker.sock';
  await new Promise((resolve,reject)=>{
   const request=http.request({socketPath:host.slice(7),method:'POST',path:'/containers/'+containerName(id)+'/resize?h='+rows+'&w='+cols,signal:slot.abort.signal},response=>{response.resume();if(response.statusCode===200)resolve();else reject(Error('Could not resize the chat terminal.'));});
   request.on('error',reject);request.end();
  });
 }
 return {ok:true};
}
export async function removeTerminal(id){
 const slot=active.get(id);slot?.close?.();
 await creating.get(id)?.catch(()=>{});
 const name=containerName(id),state=await docker(['inspect','--format','{{.Name}}',name]);
 if(state.code===0&&(await docker(['rm','-f',name])).code!==0)throw Error('Could not remove the chat terminal.');
}
export function disconnectTerminals(){for(const slot of active.values())slot.close();}

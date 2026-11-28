import {spawn} from 'node:child_process';
export function docker(args,input,{signal,maxOutput=100*1024*1024}={}){return new Promise((resolve,reject)=>{
 const child=spawn('docker',args,{signal,stdio:[input===undefined?'ignore':'pipe','pipe','pipe']});const out=[],err=[];let bytes=0;
 const add=(chunks,data)=>{bytes+=data.length;if(bytes>maxOutput){child.kill();reject(Error('Sandbox output exceeded the size limit.'));}else chunks.push(data);};
 child.stdout.on('data',data=>add(out,data));child.stderr.on('data',data=>add(err,data));child.on('error',reject);
 child.on('close',code=>resolve({code,stdout:Buffer.concat(out),stderr:Buffer.concat(err).toString()}));
 if(input!==undefined){child.stdin.on('error',()=>{if(typeof input?.unpipe==='function'){input.unpipe(child.stdin);input.destroy();}});if(typeof input?.pipe==='function')input.pipe(child.stdin);else child.stdin.end(input);}
});}

export function isolation(id,memory,pids){
 return ['--memory',memory,'--cpus','1','--pids-limit',pids,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--mount','type=bind,source='+process.env.HARNESS_HOST_WORKSPACES+'/'+id+',target=/workspace','--workdir','/workspace','-e','TMPDIR=/workspace/.tmp','-e','HOME=/workspace'];
}
export const sandboxImage=()=>process.env.SANDBOX_IMAGE||'analytics-agent-sandbox:local';
export async function ensureSandbox(id){
 const name='analytics-agent-'+id;
 const existing=await docker(['inspect','--format','{{.State.Running}}',name]);
 if(existing.code===0){if(existing.stdout.toString().trim()!=='true'){const r=await docker(['start',name]);if(r.code)throw new Error(r.stderr);}return name;}
 const r=await docker(['run','-d','--name',name,'--label','analytics-harness=true',...isolation(id,'1g','128'),sandboxImage()]);
 if(r.code)throw new Error(r.stderr);return name;
}

import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {docker} from './docker.mjs';
import {imageMime} from './image-mime.mjs';

const operation=await readFile(new URL('./workspace-ops.mjs',import.meta.url),'utf8');
const toolContainer=id=>'analytics-agent-'+id;
export async function workspace(id,action,data,signal){
 const result=await docker(['exec','-i',toolContainer(id),'timeout','--kill-after=2','30','node','--input-type=module','-e',operation,action],data===undefined?'':JSON.stringify(data),{signal});
 if(result.code)throw Error(result.stderr.trim()||'Workspace operation failed.');
 return result.stdout;
}
export async function seedSources(id,stage){
 const tar=spawn('tar',['-C',stage,'-cf','-','.'],{stdio:['ignore','pipe','ignore']});
 const exited=new Promise((resolve,reject)=>{tar.once('error',reject);tar.once('close',resolve);});
 const imported=docker(['exec','-i',toolContainer(id),'timeout','--kill-after=2','60','tar','-C','/workspace/sources','--no-same-owner','--no-same-permissions','-xf','-'],tar.stdout).finally(()=>{if(tar.exitCode===null)tar.kill();});
 const [code,result]=await Promise.all([exited,imported]);
 if(code||result.code)throw Error('Could not import the private source files.');
}
const string={type:'string'};
const text=value=>({content:[{type:'text',text:value}]});
function tool(name,description,properties,required,run){return {definition:{name,label:name,description,loadMode:'essential',parameters:{type:'object',properties,required,additionalProperties:false}},run};}
function argument(args,key){const value=args?.[key];if(typeof value!=='string')throw Error('Missing or invalid '+key+'.');return value;}
const tail=value=>value.toString().slice(-50000);
export function sandboxTools(id){
 return [
  tool('read','Read a file or image from the chat workspace. Use relative paths.',{path:string,offset:{type:'integer',minimum:1},limit:{type:'integer',minimum:1}},['path'],async(args,signal)=>{
   const data=await workspace(id,'read',{path:argument(args,'path')},signal),mimeType=imageMime(data);
   if(mimeType&&data.length<=4*1024*1024)return {content:[{type:'image',mimeType,data:data.toString('base64')}]};
   const lines=data.toString().split('\n'),offset=Number.isSafeInteger(args.offset)?Math.max(0,args.offset-1):0,limit=Number.isSafeInteger(args.limit)?Math.min(2000,Math.max(1,args.limit)):2000;
   const content=lines.slice(offset,offset+limit).join('\n');
   return text(content.slice(0,50000)+(content.length>50000||offset+limit<lines.length?'\n[Output limited; use offset/limit or bash for more.]':''));
  }),
  tool('write','Write or replace a UTF-8 file in the chat workspace.',{path:string,content:string},['path','content'],async(args,signal)=>{await workspace(id,'write',{path:argument(args,'path'),content:argument(args,'content')},signal);return text('File written.');}),
  tool('edit','Replace text that occurs exactly once in a UTF-8 workspace file.',{path:string,oldText:string,newText:string},['path','oldText','newText'],async(args,signal)=>{const oldText=argument(args,'oldText');if(!oldText)throw Error('oldText must not be empty.');await workspace(id,'edit',{path:argument(args,'path'),oldText,newText:argument(args,'newText')},signal);return text('File edited.');}),
  tool('bash','Run a Bash command in /workspace, inside a network-isolated container. Each tool call uses a new shell, not the user terminal.',{command:string,timeout:{type:'integer',minimum:1,maximum:300}},['command'],async(args,signal)=>{
   const command=argument(args,'command'),timeout=Number.isSafeInteger(args.timeout)?Math.max(1,Math.min(300,args.timeout)):60;
   const result=await docker(['exec',toolContainer(id),'timeout','--kill-after=2',String(timeout),'bash','-c',command],undefined,{signal,maxOutput:2*1024*1024});
   const output=[tail(result.stdout),tail(result.stderr)].filter(Boolean).join('\n');
   if(result.code)throw Error((output?output+'\n':'')+'Exit code '+result.code);return text(output||'Command completed.');
  })
 ];
}

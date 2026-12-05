import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {mkdir,writeFile} from 'node:fs/promises';

const LEVELS=['off','minimal','low','medium','high','xhigh','max'];

// The runtime has provider access, never the writable workspace as its cwd or HOME.
export async function openOmp(root,{model,model_input:input,effort_levels:levels,effort,quickTicket},tools,onEvent){
 const home=root+'/home',agent=root+'/config',sessions=root+'/sessions';
 await Promise.all([home,agent,sessions].map(path=>mkdir(path,{recursive:true,mode:0o700})));
 const definition={id:model,name:model,input,contextWindow:128000,maxTokens:32768,reasoning:levels.some(level=>level!=='off'),thinkingLevelMap:Object.fromEntries(LEVELS.map(level=>[level,levels.includes(level)?level:null]))};
 await writeFile(agent+'/models.yml',JSON.stringify({providers:{analytics:{api:'openai-responses',baseUrl:process.env.CODEX_BASE_URL,apiKey:'CODEX_API_KEY',models:[definition]}}}),{mode:0o600});
 const args=['/opt/omp/node_modules/.bin/omp','--mode','rpc','--offline','--no-tools','--no-extensions','--no-skills','--no-rules','--no-context-files','--no-lsp','--no-pty','--no-ui','--no-title','--no-judge','--no-spotlight','--append-system-prompt','/service/AGENTS.md','--model','analytics/'+model,'--thinking',effort,...(quickTicket?['--no-session']:['--session-dir',sessions,'--continue'])];
 const child=spawn('bun',args,{cwd:root,env:{PATH:process.env.PATH,HOME:home,TMPDIR:home,PI_CODING_AGENT_DIR:agent,PI_AUTO_QA:'false',CODEX_API_KEY:process.env.CODEX_API_KEY},stdio:['pipe','pipe','pipe']});
 const waiting=new Map(),runningTools=new Map();let ended=false,turn;
 const closed=new Promise(resolve=>child.once('close',resolve));
 function fail(error){if(ended)return;ended=true;for(const {reject} of waiting.values())reject(error);turn?.reject(error);for(const controller of runningTools.values())controller.abort();child.kill();}
 child.once('error',()=>fail(Error('Could not start OMP.')));
 child.once('close',()=>fail(Error('OMP closed before the request finished.')));
 child.stdin.on('error',()=>fail(Error('OMP input closed.')));
 child.stderr.resume();
 const send=frame=>{if(ended)throw Error('OMP is not running.');child.stdin.write(JSON.stringify(frame)+'\n');};
 function rpc(type,params={},timeoutMs=15000){
  const id=randomUUID();
  return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>fail(Error('OMP did not respond to '+type+'.')),timeoutMs);
   waiting.set(id,{resolve:data=>{clearTimeout(timeout);resolve(data);},reject:error=>{clearTimeout(timeout);reject(error);}});
   try{send({id,type,...params});}catch(error){clearTimeout(timeout);waiting.delete(id);reject(error);}
  });
 }
 async function hostTool(frame){
  const controller=new AbortController();runningTools.set(frame.id,controller);
  const tool=tools.find(tool=>tool.definition.name===frame.toolName);let result,isError=false;
  try{if(!tool)throw Error('Tool not allowed.');result=await tool.run(frame.arguments,controller.signal);}
  catch(error){isError=true;result={content:[{type:'text',text:error.message}]};}
  finally{runningTools.delete(frame.id);}
  if(!ended&&!controller.signal.aborted)send({type:'host_tool_result',id:frame.id,result,isError});
 }
 createInterface({input:child.stdout}).on('line',line=>{
  try{
   const frame=JSON.parse(line);
   if(frame.type==='response'){
    const request=waiting.get(frame.id);if(!request)return;waiting.delete(frame.id);
    if(frame.success)request.resolve(frame.data);else request.reject(Error(frame.error||'OMP rejected the request.'));
   }else if(frame.type==='host_tool_call')void hostTool(frame).catch(fail);
   else if(frame.type==='host_tool_cancel')runningTools.get(frame.targetId)?.abort();
   else if(frame.type==='prompt_result'&&frame.id===turn?.id){turn.result=frame;if(frame.sessionSettled)turn.resolve(frame);}
   else if(frame.type==='session_settled'&&turn?.result)turn.resolve(turn.result);
   else onEvent(frame);
  }catch(error){fail(error);}
 });
 async function stop(){child.stdin.end();const timer=setTimeout(()=>child.kill('SIGKILL'),3000);try{await closed;}finally{clearTimeout(timer);}}
 try{
  const state=await rpc('get_state',{},60000);
  if(state.model?.id!==model||state.model?.provider!=='analytics'||state.dumpTools?.length!==0)throw Error('OMP did not start with the expected model and disabled built-in tools.');
  const {toolNames}=await rpc('set_host_tools',{tools:tools.map(tool=>tool.definition)});
  if(toolNames.length!==tools.length||tools.some(tool=>!toolNames.includes(tool.definition.name)))throw Error('OMP did not register the sandbox tools.');
  if(state.thinkingLevel!==effort){await rpc('set_thinking_level',{level:effort});if((await rpc('get_state')).thinkingLevel!==effort)throw Error('OMP could not apply the selected effort.');}
  return {state,rpc,stop,async prompt(message,images){
   if(turn)throw Error('OMP already has a running prompt.');
   const id=randomUUID();const done=new Promise((resolve,reject)=>{turn={id,resolve,reject};});
   waiting.set(id,{resolve:()=>{},reject:turn.reject});
   const timer=setTimeout(()=>fail(Error('OMP request timed out.')),15*60_000);
   try{send({id,type:'prompt',message:/^\s*\//.test(message)?'User message (literal):\n'+message:message,images});return await done;}
   finally{clearTimeout(timer);waiting.delete(id);turn=undefined;}
  }};
 }catch(error){await stop();throw error;}
}

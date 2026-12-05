// Executed by node INSIDE the networkless chat container, not on the broker.
import {readFile,writeFile,mkdir,realpath,lstat,stat,rm} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const root='/workspace';
function path(name){
 if(typeof name!=='string'||!name||name.startsWith('/')||name.split('/').includes('..'))throw Error('Use a relative workspace path.');
 const result=resolve(root,name);if(result!==root&&!result.startsWith(root+'/'))throw Error('Path outside the workspace.');return result;
}
async function inside(file){const actual=await realpath(file);if(actual!==root&&!actual.startsWith(root+'/'))throw Error('Path outside the workspace.');return actual;}
async function exists(file){return lstat(file).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});}
async function read(name,limit=8*1024*1024){
 const file=await inside(path(name)),info=await stat(file);
 if(!info.isFile()||info.size>limit)throw Error('Not a regular workspace file within the size limit.');return readFile(file);
}
async function put(name,data,exclusive=false){
 const file=path(name),parent=dirname(file);
 await mkdir(parent,{recursive:true});await inside(parent);
 if(await exists(file))await inside(file);
 await writeFile(file,data,{flag:exclusive?'wx':'w'});
}
const exportsList=['plan.json','workflow.json','renderer.mjs'];
async function exportsFor(){const out={};for(const name of exportsList)if(await exists(path(name)))out[name]=(await read(name)).toString();return out;}
async function artifacts(){
 if(!await exists(path('artifacts.json')))return [];
 const {artifacts:items}=JSON.parse((await read('artifacts.json')).toString());
 if(!Array.isArray(items)||items.length>100)throw Error('Invalid artifact manifest.');
 const out=[],seen=new Set();let total=0;
 for(const {kind,title,path:name} of items){
  if(typeof name!=='string'||name.split('/').some(part=>!part||part.startsWith('.')||part==='uploads'||part==='sources')||seen.has(name))throw Error('Invalid or duplicate artifact path.');
  if(!['dashboard','workflow','sql','document','renderer','analysis'].includes(kind)||typeof title!=='string'||!title.trim())throw Error('Invalid artifact metadata.');
  const actual=await inside(path(name));if(/^\/workspace\/(?:sources|uploads)(?:\/|$)/.test(actual))throw Error('Artifact outside the publishable workspace.');
  const data=await read(name);total+=data.length;if(total>16*1024*1024)throw Error('Artifact package is too large.');
  const binary=kind==='document'&&(/\.(png|jpe?g|gif|bmp|webp|pdf|wav|mp3|mp4|m4a|ogg|ogv|webm|xlsx?|docx?|pptx?|zip)$/i.test(name)||data.includes(0)||!Buffer.from(data.toString()).equals(data));
  seen.add(name);out.push({path:name,title,kind,content:data.toString(binary?'base64':'utf8'),...(binary?{encoding:'base64'}:{})});
 }
 return out;
}
async function collect(){
 const result={artifacts:await exportsFor(),generatedArtifacts:await artifacts()};
 if(await exists(path('analysis.json'))){
  const hasReport=await exists(path('report.mjs'));
  for(const name of hasReport?['analysis.json','report.mjs']:['analysis.json'])if(/^\/workspace\/(?:sources|uploads)(?:\/|$)/.test(await inside(path(name))))throw Error('Analysis package outside the publishable workspace.');
  result.analysisPackage={definition:JSON.parse((await read('analysis.json')).toString()),renderer:hasReport?(await read('report.mjs')).toString():null};
 }
 return result;
}
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
try{
 const [action]=process.argv.slice(1),parts=[];for await(const chunk of process.stdin)parts.push(chunk);
 const data=parts.length?JSON.parse(Buffer.concat(parts).toString()):{};let result;
 if(action==='seed'){
  await mkdir(root+'/.tmp',{recursive:true});await inside(root+'/.tmp');
  for(const [name,content] of Object.entries(data.files)){
   if(name.includes('/')||name.startsWith('.'))throw Error('Only workspace seed files are accepted.');
   if(data.reseed||!await exists(path(name))||['results.json','AGENTS.md','ANALYSIS-CONTRACT.md','PROJECT.md','context.json','knowledge.json','knowledge.mjs'].includes(name))await put(name,content);
  }
  for(const file of data.attachments)await put(file.path,Buffer.from(file.data,'base64'),true);
  await rm(root+'/sources',{recursive:true,force:true});
  if(data.sources)await mkdir(root+'/sources');
  result=await exportsFor();
 }else if(action==='read'){
  process.stdout.write(await read(data.path));
 }else if(action==='write')await put(data.path,data.content);
 else if(action==='edit'){
  const value=(await read(data.path)).toString(),offset=value.indexOf(data.oldText);
  if(offset<0||value.indexOf(data.oldText,offset+1)>=0)throw Error('oldText must match exactly once.');
  await put(data.path,value.slice(0,offset)+data.newText+value.slice(offset+data.oldText.length));
 }else if(action==='artifacts')result=await artifacts();
 else if(action==='collect'||action==='fingerprint'){
  let digest;
  try{result=await collect();if(action==='fingerprint'||data?.before)digest=fingerprint(result);}
  catch(error){
   digest='invalid:'+fingerprint(error.message);
   if(action!=='fingerprint'&&data?.before!==digest)throw error;
  }
  if(action==='fingerprint')result=digest;
  else if(data?.before&&data.before===digest)result=null;
 }else throw Error('Unknown workspace operation.');
 if(result!==undefined)process.stdout.write(JSON.stringify(result));
}catch(error){console.error(error.message);process.exitCode=1;}

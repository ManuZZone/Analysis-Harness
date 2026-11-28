import {createHash} from 'node:crypto';
import {quote} from './analysis-contract';

// Keep the first published slug even if the chat is subsequently renamed. The suffix
// separates identically named chats and logical names truncated to PostgreSQL's limit.
function slug(title){return String(title||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,22)||'chat';}
function stableName(prefix,chat,key){
 if(!/^[a-z0-9_]{1,22}$/.test(prefix)||(key!=='@result'&&!/^[a-z][a-z0-9_]*$/.test(key)))throw Error('Invalid chat mart prefix.');
 const suffix=createHash('sha256').update(chat+'\0'+key).digest('hex').slice(0,16);
 return `${prefix}__${key.replace(/^@/,'').slice(0,21)}__${suffix}`;
}
function entries(b){return [...Object.entries(b?.tables||{}),...(b?.outputTable?[['@result',b.outputTable]]:[])];}
export function ownedMartNames(run,chat){
 const prefix='m_'+run.id.replaceAll('-','')+'_';
 return entries(run.blueprint).map(([key,name])=>{
  if(!new RegExp('^'+prefix+'(?:[0-9]+|output)$').test(name)&&!(run.blueprint.martPrefix&&name===stableName(run.blueprint.martPrefix,chat,key)))throw Error('Mart ownership could not be verified.');
  return name;
 });
}
export const martLockKey=chat=>'chat-marts:'+chat;
export async function retireMarts(db,run,chat){
 for(const name of ownedMartNames(run,chat))await db.query('DROP TABLE IF EXISTS agent_marts.'+quote(name));
 // The workflow remains as execution evidence; never resolve a historical run to
 // a table name that may now contain another snapshot.
 await db.query(`UPDATE analysis_runs SET data=NULL,blueprint=(blueprint-'tables'-'outputTable')||'{"martsRetired":true}'::jsonb WHERE id=$1`,[run.id]);
}
export async function promoteMarts(db,run,chat,prior){
 const prefix=prior?.blueprint?.martPrefix||slug(chat.custom_title||chat.title);
 if(prior){
  const shared=(await db.query("SELECT 1 FROM dashboard_views WHERE run_id=$1 AND (conversation_id<>$2 OR definition->>'calculationHash' IS DISTINCT FROM (SELECT p.calculation_hash FROM analysis_packages p JOIN analysis_runs r ON r.package_id=p.id WHERE r.id=$3)) LIMIT 1",[prior.id,chat.id,run.id])).rowCount;
  if(!shared)await retireMarts(db,prior,chat.id);
  else if(prior.blueprint.martPrefix){
   // A legacy cross-chat reference is not owned exclusively by this chat.
   // Keep that dependency under run-scoped names, freeing the stable namespace.
   ownedMartNames(prior,chat.id);
   const retained={...prior.blueprint,tables:{}};delete retained.martPrefix;
   for(const [i,[key,name]] of entries(prior.blueprint).entries()){
    const target='m_'+prior.id.replaceAll('-','')+'_'+(key==='@result'?'output':i);
    await db.query('ALTER TABLE agent_marts.'+quote(name)+' RENAME TO '+quote(target));
    if(key==='@result')retained.outputTable=target;else retained.tables[key]=target;
   }
   await db.query('UPDATE analysis_runs SET blueprint=$2 WHERE id=$1',[prior.id,retained]);
  }
 }
 ownedMartNames(run,chat.id);
 const tables=Object.create(null);let outputTable;
 for(const [key,stage] of entries(run.blueprint)){
  const name=stableName(prefix,chat.id,key);
  await db.query('ALTER TABLE agent_marts.'+quote(stage)+' RENAME TO '+quote(name));
  if(key==='@result')outputTable=name;else tables[key]=name;
 }
 const blueprint={...run.blueprint,tables,outputTable,martPrefix:prefix};
 await db.query('UPDATE analysis_runs SET blueprint=$2 WHERE id=$1',[run.id,blueprint]);
 return {...run,blueprint};
}

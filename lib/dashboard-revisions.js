import {createHash} from 'node:crypto';
import {validateDashboard,validateViewSQL} from './dashboard-contract';

function canonical(value){return Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;}
export const digest=(definition,sql,renderer)=>createHash('sha256').update(JSON.stringify(canonical({definition,sql,...(renderer==null?{}:{renderer})}))).digest('hex');
export async function bindDashboardResult(db,view,run){
 validateDashboard(view.definition);
 if(!view.approved_at||digest(view.definition,view.sql,view.renderer_html)!==view.content_hash)throw Error('Review the current approved dashboard before updating its result.');
 await validateViewSQL(view.sql,run.blueprint.tables);
 await db.query('UPDATE dashboard_views SET run_id=$2,last_query_error=NULL WHERE id=$1',[view.id,run.id]);
 return view.id;
}
export async function publishScheduledDashboard(db,run,pack){
 const view=(await db.query('SELECT * FROM dashboard_views WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',[pack.conversation_id])).rows[0];
 if(view?.approved_at&&view.definition.calculationHash===pack.calculation_hash&&view.run_id!==run.id){
  const sameSource=(await db.query('SELECT 1 FROM analysis_runs r JOIN analysis_packages p ON p.id=r.package_id WHERE r.id=$1 AND p.conversation_id=$2',[view.run_id,pack.conversation_id])).rowCount;
  if(sameSource)await bindDashboardResult(db,view,run);
 }
}

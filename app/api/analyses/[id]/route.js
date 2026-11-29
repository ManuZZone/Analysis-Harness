import {requireStableSource} from '../../../../lib/source-refresh';
import {analytics} from '../../../../lib/analytics-store';
import {explainAnalysis} from '../../../../lib/explain-analysis';
import {authOrigin} from '../../../../lib/auth';
import {resourceAccess} from '../../../../lib/ownership';
import {analysisDetails,reviewAnalysis,runAnalysis,stopAnalysis} from '../../../../lib/analyses';
export async function GET(request,{params}){const denied=await resourceAccess('analyses',(await params).id);if(denied)return denied;
 try{
  const details=await analysisDetails((await params).id);
  if(new URL(request.url).searchParams.get('preview')==='1'&&details.dashboard.html===null)return new Response('This analysis uses an interactive dashboard.',{status:404,headers:{'Cache-Control':'private, no-store'}});
  if(new URL(request.url).searchParams.get('preview')==='1')return new Response(details.dashboard.html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"}});
  return Response.json(details);
 }
 catch{return Response.json({error:'Unable to load this analysis.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
}
export async function POST(request,{params}){const denied=await resourceAccess('analyses',(await params).id);if(denied)return denied;
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 const lock=await analytics.connect();let conversationId;
 try{const {id}=await params,body=await request.json();
  conversationId=(await lock.query('SELECT conversation_id FROM analysis_packages WHERE id=$1',[id])).rows[0]?.conversation_id;
  await lock.query('SELECT pg_advisory_lock(hashtext($1))',['conversation:'+conversationId]);
  const state=(await lock.query('SELECT deleted_at,deleting_at FROM conversations WHERE id=$1',[conversationId])).rows[0];
  if(!state||state.deleted_at||state.deleting_at)throw Error('Conversation unavailable.');
  if(body.action==='stop'){const denied=await resourceAccess('analyses',id);if(denied)return denied;return Response.json(await stopAnalysis(id,body.runId));}
  if(body.action==='explain')return Response.json(await explainAnalysis(id,body.model,body.effort),{headers:{'Cache-Control':'private, no-store'}});
  if(body.action==='review'||body.action==='run')await requireStableSource();
  if(body.action==='review')return Response.json(await reviewAnalysis(id));
  if(body.action==='run')return Response.json(await runAnalysis(id,body.runId));
  return Response.json({error:'Unknown analysis action.'},{status:400});
 }catch{return Response.json({error:'Unable to update this analysis.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
 finally{await lock.query('SELECT pg_advisory_unlock(hashtext($1))',['conversation:'+conversationId]);lock.release();}
}

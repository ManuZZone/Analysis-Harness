import {sourceContext} from '../../../lib/analytics-store';
import {steps} from '../../../lib/catalog';
import {requireUser} from '../../../lib/auth';
export async function GET(){try{await requireUser();return Response.json({...await sourceContext(),steps,model:process.env.CODEX_MODEL},{headers:{'Cache-Control':'private, no-store'}});}catch(error){if(error.message==='Sign in to Analysis Harness.')return Response.json({error:'Authentication required.'},{status:401,headers:{'Cache-Control':'private, no-store'}});return Response.json({error:'The local raw snapshot is unavailable.'},{status:503,headers:{'Cache-Control':'private, no-store'}});}}

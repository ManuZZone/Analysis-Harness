import {availableModels} from '../../../lib/models';
import {requireUser} from '../../../lib/auth';
export async function GET(){try{await requireUser();return Response.json(await availableModels(),{headers:{'Cache-Control':'private, no-store'}});}catch(error){if(error.message==='Sign in to Analysis Harness.')return Response.json({error:'Authentication required.'},{status:401,headers:{'Cache-Control':'private, no-store'}});return Response.json({error:'Unable to load the available models.'},{status:503,headers:{'Cache-Control':'private, no-store'}});}}

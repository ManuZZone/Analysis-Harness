import {sourceContext} from '../../../lib/analytics-store';
import {steps} from '../../../lib/catalog';
export async function GET(){try{return Response.json({...await sourceContext(),steps,model:process.env.CODEX_MODEL});}catch{return Response.json({error:'The local raw snapshot is unavailable.'},{status:503});}}

import {availableModels} from '../../../lib/models';
export async function GET(){try{return Response.json(await availableModels());}catch{return Response.json({error:'Unable to load the available models.'},{status:503});}}

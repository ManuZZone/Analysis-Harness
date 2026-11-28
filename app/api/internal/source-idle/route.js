import {api} from '../../../../lib/workflow-builder';
export async function GET(request){
 if(!process.env.DEMO_SHARED_KEY||request.headers.get('x-demo-key')!==process.env.DEMO_SHARED_KEY)return Response.json({error:'Unauthorized'},{status:401});
 try{
  for(const status of ['running','waiting'])if((await api('/executions?status='+status+'&limit=1')).data?.length)return Response.json({idle:false});
  return Response.json({idle:true});
 }catch{return Response.json({error:'Cannot verify workflow activity.'},{status:503});}
}

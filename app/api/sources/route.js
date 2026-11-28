import {authOrigin,requireUser} from '../../../lib/auth';
import {beginSource} from '../../../lib/personal-sources';

export async function POST(request){
 const user=await requireUser();
 if(request.headers.get('origin')!==authOrigin())return Response.json({error:'Same-origin request required.'},{status:403});
 try{const {name,size}=await request.json();return Response.json({source:await beginSource(user,name,size)},{status:201});}
 catch(error){return Response.json({error:error.message},{status:400});}
}

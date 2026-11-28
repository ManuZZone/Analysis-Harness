import {requireUser} from '../../../../lib/auth';
export async function GET(req){
 if(!(await requireUser()).is_admin)return new Response(null,{status:403});
 const base=process.env.N8N_PUBLIC_URL;
 if(!base)return new Response('Configure N8N_PUBLIC_URL first.',{status:503});
 const id=new URL(req.url).searchParams.get('workflow');
 return Response.redirect(new URL(id&&/^[a-zA-Z0-9_-]+$/.test(id)?'workflow/'+id:'./',base.replace(/\/?$/,'/')),303);
}

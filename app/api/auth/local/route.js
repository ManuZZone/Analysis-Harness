import {timingSafeEqual} from 'node:crypto';
import {NextResponse} from 'next/server';
import {analytics} from '../../../../lib/analytics-store';
import {authOrigin,hashToken,newToken,setSessionCookies} from '../../../../lib/auth';
export async function POST(req){
 const origin=authOrigin(),secret=process.env.LOCAL_ACCESS_KEY;
 if(!secret||secret.length<32||origin!=='http://127.0.0.1:3480'||req.headers.get('origin')!==origin||req.headers.get('host')!=='127.0.0.1:3480')return new Response(null,{status:403});
 const key=(await req.formData()).get('key');
 if(typeof key!=='string'||!timingSafeEqual(Buffer.from(hashToken(key),'hex'),Buffer.from(hashToken(secret),'hex')))return NextResponse.redirect(origin+'/login?error=authentication',303);
 const {rows:[user]}=await analytics.query("INSERT INTO app_users(issuer,subject,email,is_admin) VALUES ('urn:local:analysis-harness','local','local@workspace.invalid',true) ON CONFLICT(issuer,subject) DO UPDATE SET subject=excluded.subject RETURNING id");
 const token=newToken(),expires=new Date(Date.now()+8*3600000);await analytics.query('INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',[hashToken(token),user.id,expires]);
 const res=NextResponse.redirect(origin+'/builder',303);res.headers.set('Cache-Control','no-store');setSessionCookies(res,token,'Expires='+expires.toUTCString());return res;
}

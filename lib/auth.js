import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {cookies} from 'next/headers';
import {appPath,basePath} from './app-path';
import * as oidc from 'openid-client';
import {analytics} from './analytics-store';

export const sessionCookie='analysis_harness_session';
export const workspaceCookie='analysis_harness_workspace';
export const flowCookie='analysis_harness_login';
export const hashToken=value=>createHash('sha256').update(value).digest('hex');
export const newToken=()=>randomBytes(32).toString('base64url');
export const authOrigin=()=>new URL(process.env.AUTH_ORIGIN).origin;
export const callbackUrl=()=>authOrigin()+(process.env.OIDC_CALLBACK_PATH||appPath('/api/auth/callback/cloudflare'));
export const cookieOptions=()=>({httpOnly:true,secure:authOrigin().startsWith('https:'),sameSite:'lax',path:basePath||'/'});
// Keep the session off unrelated applications on the same origin.
export function setSessionCookies(response,value,expiry){
  setScopedCookie(response,sessionCookie,value,expiry);
 setScopedCookie(response,workspaceCookie,'','Max-Age=0');
}
export function setScopedCookie(response,name,value,expiry){
 const paths=basePath?[basePath]:['/builder','/api','/knowledge','/home','/sources'];
 for(const path of paths)response.headers.append('Set-Cookie',name+'='+value+'; Path='+path+(expiry?'; '+expiry:'')+'; HttpOnly; SameSite=Lax'+(cookieOptions().secure?'; Secure':''));
}
export async function oidcConfiguration(){
 return oidc.discovery(new URL(process.env.OIDC_ISSUER),process.env.OIDC_CLIENT_ID,
  {client_secret:process.env.OIDC_CLIENT_SECRET,id_token_signed_response_alg:'RS256'},undefined,
  {execute:[oidc.enableNonRepudiationChecks]});
}
export const workspaceProof=(token,id)=>createHmac('sha256',token).update('workspace-id:'+id).digest('hex');
export async function sessionActor(token){
 if(!token)return null;
 return (await analytics.query('SELECT u.id,u.email,(u.is_admin OR (u.issuer=$3 AND u.email=$4)) AS is_admin,(u.is_admin AND u.id::text=$2 AND u.email=$4 AND u.issuer=$3 AND u.subject IS NOT NULL) AS "canViewAs" FROM app_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.issuer=$5',[hashToken(token),process.env.WORKSPACE_VIEW_AS_OPERATOR_ID||'',process.env.OIDC_ISSUER||'',process.env.WORKSPACE_OPERATOR_EMAIL||'',authOrigin()==='http://127.0.0.1:3480'?'urn:local:analysis-harness':process.env.OIDC_ISSUER])).rows[0]||null;
}
export async function eligibleMember(id,actor){
 if(!actor?.canViewAs||typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)||id===actor.id)return null;
 return (await analytics.query('SELECT id,email,is_admin FROM app_users WHERE id=$1 AND issuer=$2 AND subject IS NOT NULL',[id,process.env.OIDC_ISSUER])).rows[0]||null;
}
export async function sessionUser(token,workspace){
 const actor=await sessionActor(token);if(!workspace||!actor)return actor;
 const match=/^([0-9a-f-]{36})[.]([0-9a-f]{64})$/.exec(workspace);
 if(!match||!timingSafeEqual(Buffer.from(match[2],'hex'),Buffer.from(workspaceProof(token,match[1]),'hex')))return null;
 const member=await eligibleMember(match[1],actor);
 return member?{...member,operator:{id:actor.id,email:actor.email,canViewAs:true}}:null;
}
export async function currentUser(){const jar=await cookies();return sessionUser(jar.get(sessionCookie)?.value,jar.get(workspaceCookie)?.value);}
export async function requireUser(){const user=await currentUser();if(!user)throw Error('Sign in to Analysis Harness.');return user;}
export async function provisionIdentity(claims){
 if(typeof claims.sub!=='string'||!claims.sub||claims.iss!==process.env.OIDC_ISSUER||claims.email_verified!==true||typeof claims.email!=='string'||!/^\S+@[^@\s]+$/.test(claims.email)||!process.env.OIDC_EMAIL_DOMAIN||claims.email.split('@').pop().toLowerCase()!==process.env.OIDC_EMAIL_DOMAIN.toLowerCase())throw Error('A verified workspace identity is required.');
 const email=claims.email.toLowerCase(),db=await analytics.connect();
 try{
  await db.query('BEGIN');
  let user=(await db.query('SELECT * FROM app_users WHERE issuer=$1 AND subject=$2 FOR UPDATE',[claims.iss,claims.sub])).rows[0];
  if(user){
   await db.query('UPDATE app_users SET email=$2 WHERE id=$1',[user.id,email]);
  }else{
   user=(await db.query('INSERT INTO app_users(issuer,subject,email) VALUES($1,$2,$3) ON CONFLICT(issuer,subject) DO UPDATE SET email=EXCLUDED.email RETURNING *',[claims.iss,claims.sub,email])).rows[0];
  }
  await db.query('COMMIT');return user;
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}

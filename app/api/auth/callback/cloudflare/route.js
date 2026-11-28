import {appPath} from '../../../../../lib/app-path';
import {NextResponse} from 'next/server';
import * as oidc from 'openid-client';
import {analytics} from '../../../../../lib/analytics-store';
import {authOrigin,callbackUrl,cookieOptions,flowCookie,hashToken,newToken,oidcConfiguration,provisionIdentity,setSessionCookies,sessionCookie} from '../../../../../lib/auth';
export async function GET(request){
 let response,phase='login-cookie',identityChecks;
 try{
  const token=request.cookies.get(flowCookie)?.value;if(!token)throw Error('Missing login transaction.');
  phase='login-transaction';
  const flow=(await analytics.query('DELETE FROM auth_flows WHERE token_hash=$1 AND expires_at>now() RETURNING *',[hashToken(token)])).rows[0];
  if(!flow)throw Error('Expired login transaction.');
  const url=new URL(callbackUrl());url.search=new URL(request.url).search;
  phase='provider-discovery';
  const configuration=await oidcConfiguration();
  phase='code-exchange';
  const tokens=await oidc.authorizationCodeGrant(configuration,url,{pkceCodeVerifier:flow.verifier,expectedState:flow.state,expectedNonce:flow.nonce,idTokenExpected:true});
  phase='id-token';
  const claims=tokens.claims();
  if(!claims||!Number.isFinite(claims.exp)||claims.exp*1000<=Date.now())throw Error('Invalid login expiry.');
  phase='identity';
  identityChecks={subjectPresent:typeof claims.sub==='string'&&Boolean(claims.sub),issuerMatches:claims.iss===process.env.OIDC_ISSUER,emailPresent:typeof claims.email==='string',emailVerified:claims.email_verified===true,emailVerificationPresent:Object.hasOwn(claims,'email_verified')};
  const user=await provisionIdentity(claims),session=newToken();
  phase='session';
  const previous=request.cookies.get(sessionCookie)?.value;
  if(previous)await analytics.query('DELETE FROM app_sessions WHERE token_hash=$1',[hashToken(previous)]);
  const sessionExpires=new Date(Date.now()+8*60*60*1000);
  await analytics.query('INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',[hashToken(session),user.id,sessionExpires]);
  response=NextResponse.redirect(new URL(appPath('/builder'),authOrigin()));
  response.cookies.set(flowCookie,'',{...cookieOptions(),path:new URL(callbackUrl()).pathname,maxAge:0});
  setSessionCookies(response,session,'Expires='+sessionExpires.toUTCString());
 }catch(error){
  const code=typeof error.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.code)?error.code:'UNCLASSIFIED';
  console.error('Analysis Harness login failed',JSON.stringify({phase,code,...(phase==='identity'?{identityChecks}:{})}));
  response=NextResponse.redirect(new URL(appPath('/login?error=authentication'),authOrigin()));
 }
 response.headers.set('Cache-Control','no-store');response.headers.set('Referrer-Policy','no-referrer');
 if(!response.headers.has('Set-Cookie'))response.cookies.set(flowCookie,'',{...cookieOptions(),path:new URL(callbackUrl()).pathname,maxAge:0});return response;
}

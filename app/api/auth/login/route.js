import {appPath} from '../../../../lib/app-path';
import {NextResponse} from 'next/server';
import * as oidc from 'openid-client';
import {analytics} from '../../../../lib/analytics-store';
import {authOrigin,callbackUrl,cookieOptions,flowCookie,hashToken,newToken,oidcConfiguration} from '../../../../lib/auth';
export async function GET(){
 try{
  const config=await oidcConfiguration(),token=newToken(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
  const challenge=await oidc.calculatePKCECodeChallenge(verifier);
  await analytics.query("INSERT INTO auth_flows(token_hash,state,nonce,verifier,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes')",[hashToken(token),state,nonce,verifier]);
  const url=oidc.buildAuthorizationUrl(config,{redirect_uri:callbackUrl(),scope:'openid email profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256',response_mode:'query'});
  const response=NextResponse.redirect(url);response.headers.set('Cache-Control','no-store');
  response.cookies.set(flowCookie,token,{...cookieOptions(),path:new URL(callbackUrl()).pathname,maxAge:600});return response;
 }catch{return NextResponse.redirect(new URL(appPath('/login?error=configuration'),authOrigin()));}
}

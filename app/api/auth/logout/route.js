import {appPath} from '../../../../lib/app-path';
import {NextResponse} from 'next/server';
import {analytics} from '../../../../lib/analytics-store';
import {authOrigin,setSessionCookies,hashToken,sessionCookie} from '../../../../lib/auth';
export async function POST(request){
 const token=request.cookies.get(sessionCookie)?.value;
 if(token)await analytics.query('DELETE FROM app_sessions WHERE token_hash=$1',[hashToken(token)]);
 const response=NextResponse.redirect(new URL(appPath('/login'),authOrigin()),303);
 setSessionCookies(response,'','Max-Age=0');response.headers.set('Cache-Control','no-store');return response;
}

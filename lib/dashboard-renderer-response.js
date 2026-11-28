import {dashboardFrameClient} from './dashboard-frame-client';
import {authOrigin} from './auth';
export function frameResponse(request,html){
  if(request.headers.get('sec-fetch-dest')!=='iframe')return new Response('Open this renderer through the Analytics dashboard.',{status:403});
  return new Response('<!doctype html><script>'+dashboardFrameClient(authOrigin())+'</script>'+html,{headers:{
   'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-DNS-Prefetch-Control':'off',
   'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
   'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; webrtc 'block'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
  }});
}

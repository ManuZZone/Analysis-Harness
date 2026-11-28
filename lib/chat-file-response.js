import {mediaType} from './chat-file-types.mjs';

export function chatFileResponse(request, bytes, name, {inlineImage=false}={}) {
 const query=new URL(request.url).searchParams;
 const mime=mediaType(bytes,name);
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"};
 if(query.get('sample')==='1'){
  const sample=bytes.subarray(0,32768);
  return Response.json({text:sample.toString('utf8'),truncated:sample.length<bytes.length},{headers});
 }
 const inline=(query.get('preview')==='1'&&mime!=='application/octet-stream')||(inlineImage&&mime.startsWith('image/')&&!query.has('download'));
 headers['Content-Type']=mime;
 headers['Content-Disposition']=(inline?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(name.split('/').pop()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
 return new Response(bytes,{headers});
}

export function workspaceFetch(url,options={}){
 const headers=new Headers(options.headers);
 headers.set('X-Workspace-Id',document.body.dataset.workspace||'none');
 return fetch(url,{...options,headers});
}

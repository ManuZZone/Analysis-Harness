const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function dashboardLink(row,column){
 const origin=process.env.NEXT_PUBLIC_RECORD_ORIGIN;
 if(!origin||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(origin)||!/^\/(?!\/)/.test(column.hrefTemplate))return null;
 let valid=true;const path=column.hrefTemplate.replace(/{([a-z][a-z0-9_]*)}/g,(_,key)=>{if(!uuid.test(row[key]))valid=false;return encodeURIComponent(row[key]||'');});
 return valid?origin+path:null;
}

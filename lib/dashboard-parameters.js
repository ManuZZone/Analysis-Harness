// Dashboard inputs are bound as values, never substituted into SQL text.
export const dashboardParameterNames=['from','to','search','sortKey','sortDirection','pageIndex','pageSize'];
export function normalizeDashboardParameters(sql){
 const bindings=[],parts=[];
 const identifier=/[a-z_\u0080-\uFFFF][a-z_0-9$\u0080-\uFFFF]*/iy;
 const dollarQuote=/\$(?:[a-z_\u0080-\uFFFF][a-z_0-9\u0080-\uFFFF]*)?\$/iy;
 const parameter=/:([a-z_][a-z_0-9]*)/iy;
 function matchAt(pattern,index){pattern.lastIndex=index;return pattern.exec(sql);}
 function quotedEnd(start,quote,escape=false){
  for(let i=start+1;i<sql.length;i++){
   if(escape&&sql[i]==='\\'){i++;continue;}
   if(sql[i]===quote){if(sql[i+1]!==quote)return i+1;i++;}
  }
  return sql.length;
 }
 let start=0,positional=false;
 for(let i=0;i<sql.length;){
  const ch=sql[i],pair=sql.slice(i,i+2);
  if(pair==='--'){while(i<sql.length&&sql[i]!=='\n'&&sql[i]!=='\r')i++;continue;}
  if(pair==='/*'){
   i+=2;let depth=1;
   while(i<sql.length&&depth){
    if(sql.startsWith('/*',i)){depth++;i+=2;}
    else if(sql.startsWith('*/',i)){depth--;i+=2;}
    else i++;
   }
   continue;
  }
  if(ch==='\''||ch==='"'){i=quotedEnd(i,ch);continue;}
  if((ch==='e'||ch==='E')&&sql[i+1]==="'"){i=quotedEnd(i+1,"'",true);continue;}
  const word=matchAt(identifier,i);
  if(word){i+=word[0].length;continue;}
  if(ch==='$'){
   const delimiter=matchAt(dollarQuote,i)?.[0];
   if(delimiter){const end=sql.indexOf(delimiter,i+delimiter.length);i=end<0?sql.length:end+delimiter.length;continue;}
   if(/[0-9]/.test(sql[i+1]||''))positional=true;
  }
  if(pair==='::'){i+=2;continue;}
  if(ch===':'){
   const param=matchAt(parameter,i);
   if(param){
    const name=param[1];
    if(!dashboardParameterNames.includes(name))throw Error('Unsupported dashboard SQL parameter: :'+name+'.');
    if(!bindings.includes(name))bindings.push(name);
    parts.push(sql.slice(start,i),'$'+(bindings.indexOf(name)+1));
    i+=param[0].length;start=i;continue;
   }
  }
  i++;
 }
 if(positional&&bindings.length)throw Error('Use either named or positional dashboard SQL parameters, not both.');
 return {sql:parts.join('')+sql.slice(start),bindings};
}

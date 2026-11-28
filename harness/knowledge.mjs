import {readFile} from 'node:fs/promises';

const [action,...args]=process.argv.slice(2);
const entries=JSON.parse(await readFile(new URL('./knowledge.json',import.meta.url),'utf8'));
if(action==='list'){
 console.log(JSON.stringify(entries.map(({id,title})=>({id,title})),null,2));
}else if(action==='search'&&args.length){
 const terms=args.join(' ').toLocaleLowerCase().split(/\s+/u).filter(Boolean);
 const found=entries.map(entry=>{
  const text=(entry.title+'\n'+entry.content).toLocaleLowerCase();
  return {id:entry.id,title:entry.title,matchedTerms:terms.filter(term=>text.includes(term))};
 }).filter(entry=>entry.matchedTerms.length).sort((a,b)=>b.matchedTerms.length-a.matchedTerms.length||a.title.localeCompare(b.title));
 console.log(JSON.stringify(found,null,2));
}else if(action==='read'&&args.length===1){
 const entry=entries.find(entry=>entry.id===args[0]);
 if(!entry)throw Error('Knowledge entry not present in the current index.');
 console.log(JSON.stringify(entry,null,2));
}else{
 console.error('Usage: node knowledge.mjs list | search <terms> | read <entry-id>');
 process.exitCode=1;
}

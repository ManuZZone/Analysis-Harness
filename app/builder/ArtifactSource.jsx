import {useEffect,useState} from 'react';
import './artifact-source.css';

function renderToken(node,i){
 if(node.type==='text')return node.value;
 return <span key={i} className={node.properties.className?.join(' ')}>{node.children.map(renderToken)}</span>;
}
export default function ArtifactSource({file}){
 const [tokens,setTokens]=useState(null);
 useEffect(()=>{
  let current=true;
  import('./artifact-format').then(({previewTokens})=>previewTokens(file.path,file.content)).then(result=>{if(current)setTokens(result);}).catch(()=>{});
  return ()=>{current=false;};
 },[file]);
 return <pre className="artifact-source" tabIndex={0} aria-label={file.path}><code>{tokens?tokens.map(renderToken):file.content}</code></pre>;
}

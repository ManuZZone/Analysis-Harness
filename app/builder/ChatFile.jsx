'use client';
import {useEffect,useState} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {appPath} from '../../lib/app-path';
import {workspaceFetch} from '../../lib/workspace-fetch';
import './chat-file.css';

function tableRows(text,delimiter){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length&&rows.length<11;i++){
  const c=text[i];
  if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;}
  else if(c==='"')quoted=!quoted;
  else if(!quoted&&(c===delimiter||c==='\n')){row.push(cell);cell='';if(c==='\n'){rows.push(row);row=[];}}
  else if(quoted||c!=='\r')cell+=c;
 }
 if(rows.length<11&&(row.length||cell))rows.push([...row,cell]);
 return rows;
}
function TextPreview({url,name}){
 const [sample,setSample]=useState(null),[error,setError]=useState(false);
 useEffect(()=>{const ac=new AbortController();workspaceFetch(url+'?sample=1',{signal:ac.signal}).then(async r=>{if(!r.ok)throw Error();const data=await r.json();if(!ac.signal.aborted)setSample(data);}).catch(()=>{if(!ac.signal.aborted)setError(true);});return()=>ac.abort();},[url]);
 if(error)return <p role="alert">Preview unavailable. Download the original file.</p>;
 if(!sample)return <p role="status">Loading preview…</p>;
 if(/\.(csv|tsv)$/i.test(name)){
  const [head=[],...rows]=tableRows(sample.text, /\.tsv$/i.test(name)?'\t':',');
  return <div className="chat-file-scroll"><table><caption>Sample · first {rows.length} data rows</caption><thead><tr>{head.map((v,i)=><th key={i} scope="col">{v}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>;
 }
 return <div className="chat-file-scroll">{/\.(md|markdown)$/i.test(name)?<Markdown skipHtml remarkPlugins={[remarkGfm]} components={{img:({alt})=><span>{alt}</span>}}>{sample.text}</Markdown>:<pre>{sample.text}</pre>}{sample.truncated&&<small>Partial preview · download the full file.</small>}</div>;
}
export default function ChatFile({file,artifact=false,onImage}){
 const name=file.path||file.name,url=appPath(artifact?'/api/artifacts/':'/api/attachments/')+file.id,src=url+'?preview=1';
 const mime=file.binary_mime||file.mimeType||'',ext=name.split('.').pop().toLowerCase();
 const kind=mime.startsWith('image/')||/^(png|jpe?g|gif|bmp|webp|svg)$/.test(ext)?'image':mime.startsWith('audio/')||/^(wav|mp3|ogg|m4a)$/.test(ext)?'audio':mime.startsWith('video/')||/^(mp4|webm|ogv)$/.test(ext)?'video':/^html?$/.test(ext)?'html':mime.startsWith('text/')||/^(md|markdown|txt|csv|tsv|json|xml|sql|log|ya?ml|js|mjs|css|py)$/.test(ext)?'text':null;
 const [open,setOpen]=useState(kind==='image'||(artifact&&file.kind==='document'&&Boolean(kind)));
 return <section className="chat-file" aria-label={'File: '+name}><div className="chat-file-bar"><span><strong>{name}</strong>{file.size!=null&&<small>{Math.ceil(file.size/1024)} KB</small>}</span>{kind&&<button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{open?'Hide preview':'Preview'}</button>}<a href={url+'?download=1'} download>Download</a></div>
 {open&&kind&&<div className="chat-file-body">{kind==='image'?<button className="chat-file-image" type="button" onClick={()=>onImage({src,name})}><img loading="lazy" src={src} alt={name}/></button>:kind==='audio'?<audio src={src} controls preload="none"/>:kind==='video'?<video src={src} controls preload="metadata"/>:kind==='html'?<iframe title={name+' (static preview)'} loading="lazy" sandbox="" referrerPolicy="no-referrer" src={src}/>:<TextPreview url={url} name={name}/>}</div>}</section>;
}

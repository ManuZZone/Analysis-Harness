'use client';
import {useEffect,useRef,useState} from 'react';
import {appPath} from '../../lib/app-path';
import '@xterm/xterm/css/xterm.css';
import './terminal.css';

const marker={'X-Workspace-Terminal':'1'};
function Screen({id,attempt,onStatus}){
 const host=useRef(null);
 useEffect(()=>{
  const abort=new AbortController(),{signal}=abort;
  const endpoint=appPath('/api/conversations/')+id+'/terminal';
  let terminal,observer,connection,reader,pending='',size=null,busy=false;
  const flush=async()=>{
   if(!connection||busy||signal.aborted)return;
   busy=true;
   try{
    while((pending||size)&&!signal.aborted){
     let data;
     if(pending){const input=pending.slice(0,8000);pending=pending.slice(input.length);data={input};}
     else{data=size;size=null;}
     const response=await fetch(endpoint,{method:'POST',headers:{...marker,'Content-Type':'application/json'},body:JSON.stringify({connection,...data}),signal});
     if(!response.ok)throw Error((await response.json()).error||'Could not send terminal input.');
    }
   }catch(error){if(!signal.aborted){terminal.options.disableStdin=true;onStatus({error:error.message});abort.abort();}}
   finally{busy=false;}
  };
  async function connect(){
   onStatus({label:'Connecting…'});
   try{
    const [{Terminal},{FitAddon}]=await Promise.all([import('@xterm/xterm'),import('@xterm/addon-fit')]);
    if(signal.aborted)return;
    terminal=new Terminal({fontFamily:'ui-monospace, SFMono-Regular, Menlo, monospace',fontSize:12,scrollback:1000,cursorBlink:false,disableStdin:true,theme:{background:'#302924',foreground:'#f0edf5',cursor:'#f4dbc6',selectionBackground:'#974210'},linkHandler:{activate(){}}});
    const fit=new FitAddon();terminal.loadAddon(fit);terminal.open(host.current);
    terminal.textarea?.setAttribute('aria-label','Terminal input for this chat');
    terminal.onResize(dimensions=>{size=dimensions;void flush();});
    terminal.onData(text=>{
     if(pending.length+text.length>65536){terminal.options.disableStdin=true;onStatus({error:'Too much terminal input at once. Reconnect and paste a smaller selection.'});abort.abort();return;}
     pending+=text;void flush();
    });
    observer=new ResizeObserver(()=>fit.fit());observer.observe(host.current);fit.fit();
    const response=await fetch(endpoint,{headers:marker,signal,cache:'no-store'});
    if(!response.ok)throw Error((await response.json()).error||'Could not open the terminal.');
    connection=response.headers.get('x-terminal-connection');if(!connection||!response.body)throw Error('The shell connection is unavailable.');
    size={cols:terminal.cols,rows:terminal.rows};void flush();
    terminal.options.disableStdin=false;terminal.focus();onStatus({label:'Connected'});
    reader=response.body.getReader();
    for(;;){const {value,done}=await reader.read();if(done)break;if(signal.aborted)return;await new Promise(resolve=>terminal.write(value,resolve));}
    onStatus({error:'Terminal disconnected. Reconnect to continue.'});
   }catch(error){if(!signal.aborted)onStatus({error:error.message});}
   finally{if(terminal&&!signal.aborted)terminal.options.disableStdin=true;}
  }
  void connect();
  return()=>{abort.abort();observer?.disconnect();void reader?.cancel().catch(()=>{});terminal?.dispose();};
 },[id,attempt,onStatus]);
 return <div ref={host} className="chat-terminal-screen"/>;
}
export default function TerminalPanel({id}){
 const [open,setOpen]=useState(false),[attempt,retry]=useState(0),[status,setStatus]=useState({label:'Connecting…'});
 return <section className="chat-terminal" aria-label="Chat terminal">
  <header className="chat-terminal-toolbar">
   <button type="button" aria-expanded={open} aria-controls={open?'chat-terminal-output':undefined} onClick={()=>setOpen(value=>!value)}>
    <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="m6 7.5 2 2.5-2 2.5m4.5 0h3"/></svg>
    Terminal
   </button>
   {open&&<><span role="status">{status.error?'Disconnected':status.label}</span>{status.error&&<button type="button" className="chat-terminal-retry" onClick={()=>retry(value=>value+1)}>Reconnect</button>}</>}
  </header>
  {open&&<div id="chat-terminal-output"><Screen id={id} attempt={attempt} onStatus={setStatus}/>{status.error&&<p role="alert">{status.error}</p>}</div>}
 </section>;
}

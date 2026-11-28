export const dashboardFrameClient=origin=>String.raw`
(() => {
 let port,sequence=0;
 const pending=new Map();let connected;
 const ready=new Promise(resolve=>{connected=resolve;});
 window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==${JSON.stringify(origin).replaceAll('<','\\u003c')})return;
  if(event.data?.type==='analytics:host-ready'){parent.postMessage({type:'analytics:ready'},event.origin);return;}
  if(port||event.data?.type!=='analytics:connect'||event.ports.length!==1)return;
  port=event.ports[0];
  port.onmessage=event=>{
   const reply=event.data,request=pending.get(reply?.requestId);if(!request)return;
   pending.delete(reply.requestId);
   if(reply.ok)request.resolve(reply.result);
   else{const error=new Error(reply.error||'Dashboard request failed.');if(reply.code==='cancelled')error.name='AbortError';request.reject(error);}
  };
  port.start();connected(event.data.config);
  if(event.data.config.standalone){
   const expand=()=>{
    const style=document.createElement('style');
    style.textContent='html body > main{width:100%;max-width:none;box-sizing:border-box}';
    document.head.append(style);
   };
   if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',expand,{once:true});else expand();
  }
  if(event.data.config.previewSelection){
   const setup=()=>{
    let hovered=null,clicked=null;
    const overlays=new Map();
    const component=target=>target.closest('button,input,select,textarea,label,section,article,figure,table,details,fieldset,div,p,h1,h2,h3');
    function path(element){
     const parts=[];
     for(let node=element;node&&node!==document.body;node=node.parentElement){
      const tag=node.localName;
      if(!/^[a-z][a-z0-9-]*$/.test(tag))return null;
      const siblings=[...node.parentElement.children].filter(item=>item.localName===tag);
      parts.unshift(tag+':nth-of-type('+(siblings.indexOf(node)+1)+')');
     }
     return 'body > '+parts.join(' > ');
    }
    function remove(element){
     const entry=overlays.get(element);
     clearTimeout(entry.timer);entry.overlay.remove();overlays.delete(element);
     if(hovered===element)hovered=null;
    }
    function position(element,overlay){
     if(!element.isConnected){remove(element);return;}
     const rect=element.getBoundingClientRect();
     const padding=4;
     Object.assign(overlay.style,{left:(rect.left-padding)+'px',top:(rect.top-padding)+'px',width:(rect.width+2*padding)+'px',height:(rect.height+2*padding)+'px'});
    }
    function show(element){
     const existing=overlays.get(element);
     if(existing){clearTimeout(existing.timer);position(element,existing.overlay);return;}
     const overlay=document.createElement('div');
     overlay.style.cssText='position:fixed;pointer-events:none;border:2px solid #5746ff;border-radius:8px;z-index:2147483647;box-sizing:border-box';
     overlays.set(element,{overlay});document.body.append(overlay);position(element,overlay);
    }
    function trackHover(target){
     if(hovered===target)return;
     if(hovered){const previous=hovered;overlays.get(previous).timer=setTimeout(()=>remove(previous),200);}
     hovered=target;
     if(target)show(target);
    }
    document.addEventListener('pointerover',event=>{
     const target=component(event.target);
     trackHover(target===document.body?null:target);
    });
    document.addEventListener('pointerout',event=>{if(!event.relatedTarget)trackHover(null);});
    document.addEventListener('click',event=>{
     const element=component(event.target);
     if(event.detail===1){clicked=element;return;}
     if(element!==clicked){clicked=null;return;}
     if(event.detail!==3||!element)return;
     clicked=null;
     const selector=path(element);
     if(!selector)return;
     event.preventDefault();event.stopPropagation();
     const {clientX,clientY}=event;
     request('selectElement',{selector}).then(()=>{
      if(overlays.has(element))remove(element);
      const pulse=document.createElement('span');
      pulse.setAttribute('aria-hidden','true');
      pulse.style.cssText='position:fixed;left:'+clientX+'px;top:'+clientY+'px;width:24px;height:24px;box-sizing:border-box;border:2px solid #5746ff;border-radius:50%;background:#5746ff22;pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%)';
      document.body.append(pulse);
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
      pulse.animate([{opacity:1,scale:reduced?1:.65},{opacity:0,scale:reduced?1:1.8}],{duration:240,easing:'ease-out'}).onfinish=()=>pulse.remove();
     }).catch(()=>{});
    },true);
    const reposition=()=>{for(const [element,{overlay}] of overlays)position(element,overlay);};
    document.addEventListener('scroll',reposition,true);window.addEventListener('resize',reposition);
    document.addEventListener('keydown',event=>{if(event.key==='Escape')for(const element of overlays.keys())remove(element);});
   };
   if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
  }
  const observeHeight=()=>{
   let previousHeight;
   const reportHeight=()=>{
    const height=Math.ceil(document.body.getBoundingClientRect().height+parseFloat(getComputedStyle(document.body).marginTop)+parseFloat(getComputedStyle(document.body).marginBottom));
    if(height!==previousHeight){previousHeight=height;port.postMessage({type:'resize',height});}
   };
   new ResizeObserver(reportHeight).observe(document.body);
   reportHeight();
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',observeHeight,{once:true});else observeHeight();
 });
 async function request(type,payload){
  await ready;const requestId=String(++sequence);
  return new Promise((resolve,reject)=>{pending.set(requestId,{resolve,reject});port.postMessage({type,requestId,...payload});});
 }
 parent.postMessage({type:'analytics:ready'},'*');
 window.analytics=Object.freeze({
  ready,
  query:input=>request('query',{input}),
  openLink:(queryId,rowIndex,field)=>request('openLink',{queryId,rowIndex,field})
 });
})();
`;

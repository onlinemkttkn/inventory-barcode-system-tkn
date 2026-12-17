(() => {
  'use strict';
  const rendered=new WeakMap();
  const keys=['data-live-key','id','data-product','data-event','data-price','data-count','data-bill','data-allocation','data-revoke-manager','data-quantity','data-delete','data-id'];
  const text=(node,value)=>{if(!node)return;value=String(value??'');if(node.textContent!==value)node.textContent=value;};
  const value=(node,next)=>{if(node&&node.value!==String(next??''))node.value=String(next??'');};
  function key(node){
    if(node.nodeType!==1)return '';
    for(const name of keys)if(node.hasAttribute(name))return node.localName+':'+name+':'+node.getAttribute(name);
    if(node.hasAttribute('data-qty'))return 'qty:'+node.dataset.qty+':'+node.dataset.delta;
    return node.localName==='option'?'option:'+node.value:'';
  }
  function compatible(a,b){return a?.nodeType===b.nodeType&&(b.nodeType!==1||a.localName===b.localName&&a.namespaceURI===b.namespaceURI)&&key(a)===key(b);}
  function children(target,next,options){
    const old=[...target.childNodes],byKey=new Map(old.map(node=>[key(node),node]).filter(([k])=>k)),used=new Set();let cursor=target.firstChild;
    for(const fresh of [...next.childNodes]){
      const k=key(fresh);let node=k?byKey.get(k):cursor;
      if(!node||used.has(node)||!compatible(node,fresh))node=!k?old.find(candidate=>!used.has(candidate)&&!key(candidate)&&compatible(candidate,fresh)):null;
      if(!node){node=fresh.cloneNode(true);target.insertBefore(node,cursor);}else{if(node!==cursor)target.insertBefore(node,cursor);morph(node,fresh,options);}
      used.add(node);cursor=node.nextSibling;
    }
    for(const node of old)if(!used.has(node)&&node.parentNode===target)node.remove();
  }
  function morph(node,next,options){
    if(node.nodeType===3||node.nodeType===8){if(node.nodeValue!==next.nodeValue)node.nodeValue=next.nodeValue;return;}
    if(node.nodeType!==1||options.preserveDrafts!==false&&node.isEqualNode(next))return;
    const form=/^(input|textarea|select)$/.test(node.localName),focused=node===document.activeElement||node.contains(document.activeElement);
    const dirty=form&&(node.localName==='select'?[...node.options].some(o=>o.selected!==o.defaultSelected):node.value!==node.defaultValue||node.checked!==node.defaultChecked);
    const preserve=form&&options.preserveDrafts!==false&&(focused||dirty),saved=form?{value:node.value,checked:node.checked}:null;
    for(const attr of [...node.attributes])if(!next.hasAttribute(attr.name))node.removeAttribute(attr.name);
    for(const attr of [...next.attributes])if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
    children(node,next,options);
    if(form){
      if(node.localName!=='select'||[...node.options].some(option=>option.value===(preserve?saved.value:next.value)))value(node,preserve?saved.value:next.value);
      if(node.localName==='input'&&/^(checkbox|radio)$/.test(node.type)){const checked=preserve?saved.checked:next.checked;if(node.checked!==checked)node.checked=checked;}
    }
  }
  function html(target,markup,options={}){
    if(!target)return;markup=String(markup??'');const previous=rendered.get(target);
    if(previous?.markup===markup&&previous.scope===options.scope&&options.preserveDrafts!==false)return;
    const active=document.activeElement,focused=target.contains(active),scroll=[target.scrollLeft,target.scrollTop,window.scrollX,window.scrollY];let selection;
    if(focused)try{selection=[active.selectionStart,active.selectionEnd,active.selectionDirection];}catch{}
    const next=target.cloneNode(false);next.innerHTML=markup;
    if(previous&&previous.scope!==options.scope)target.replaceChildren(...next.childNodes);else children(target,next,options);
    rendered.set(target,{markup,scope:options.scope});
    if(focused&&active.isConnected&&document.activeElement!==active){active.focus({preventScroll:true});if(selection?.[0]!=null)try{active.setSelectionRange(...selection);}catch{}}
    if(target.scrollLeft!==scroll[0])target.scrollLeft=scroll[0];if(target.scrollTop!==scroll[1])target.scrollTop=scroll[1];
    if(window.scrollX!==scroll[2]||window.scrollY!==scroll[3])window.scrollTo({left:scroll[2],top:scroll[3],behavior:'instant'});
  }
  window.TKNLiveUI=Object.freeze({text,value,html});
})();

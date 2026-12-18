// Event and storefront POS use the same touch breakpoints and keyboard behavior.
export function initEventWorkspace(onLayout){
 const body=document.body,root=document.documentElement;
 const touch=matchMedia('(pointer:coarse)').matches||(navigator.maxTouchPoints>0&&(/iPad|iPhone|iPod|Android/i.test(navigator.userAgent)||navigator.platform==='MacIntel'));
 if(touch)body.classList.add('event-touch-workspace');
 let width=innerWidth,baseline=innerHeight,queued=false;
 const toggle=(name,on)=>{if(body.classList.contains(name)!==on)body.classList.toggle(name,on);};
 const css=(name,value)=>{if(root.style.getPropertyValue(name)!==value)root.style.setProperty(name,value);};
 function update(){
  queued=false;const view=visualViewport,height=view?.height||innerHeight,editing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');
  if(Math.abs(innerWidth-width)>60){width=innerWidth;baseline=innerHeight;}if(!editing)baseline=Math.max(baseline,innerHeight);
  const keyboard=editing&&(touch||innerWidth<=1024)&&baseline-height>120;toggle('event-keyboard-open',keyboard);
  toggle('event-modal-open',[...document.querySelectorAll('dialog[open]')].some(node=>node.getBoundingClientRect().height>0));
  css('--event-visible-height',height+'px');css('--event-visible-top',(keyboard?Math.max(0,view?.offsetTop||0):0)+'px');onLayout?.();
 }
 const schedule=()=>{if(!queued){queued=true;requestAnimationFrame(update);}};
 visualViewport?.addEventListener('resize',schedule);visualViewport?.addEventListener('scroll',schedule);window.addEventListener('resize',schedule);
 document.addEventListener('focusin',schedule);document.addEventListener('focusout',()=>setTimeout(schedule,80));
 new MutationObserver(schedule).observe(body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','class']});update();
 return {focusSearch(){if(!touch&&innerWidth>1024)document.getElementById('scanCode')?.focus({preventScroll:true});}};
}

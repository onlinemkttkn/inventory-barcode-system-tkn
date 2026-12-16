(() => {
 'use strict';
 if(document.body?.classList.contains('tkn-print-page'))return;
 const mobile=matchMedia('(max-width:1024px)'),$=id=>document.getElementById(id);
 const page=location.pathname.split('/').pop(),pageType=({'pos.html':'pos','mobile-stock-check.html':'stock','stock-promotions.html':'promotions','dashboard.html':'dashboard'})[page]||'other';
 const body=document.body;body.classList.add('tkn-mobile-workspace');body.dataset.workspacePage=pageType;
 const schedule=fn=>{let queued=false;return()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;fn();});};};
 const setText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
 function observe(nodes,callback,attributes=false){const update=schedule(callback),observer=new MutationObserver(update);for(const node of nodes.filter(Boolean))observer.observe(node,{childList:true,subtree:true,characterData:true,...(attributes?{attributes:true,attributeFilter:['disabled','class','hidden','open']}: {})});update();return observer;}
 function goTo(node){if(!mobile.matches||!node)return;node.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});}
 function tabs(selector,attribute,initial,callback){
  const buttons=[...document.querySelectorAll(selector)];
  function activate(value,scroll=false){body.dataset[attribute]=value;for(const button of buttons){const active=(button.dataset.posView||button.dataset.promoView)===value;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}callback?.(value);if(scroll)goTo(buttons[0]?.parentElement);}
  buttons.forEach((button,index)=>{button.addEventListener('click',()=>activate(button.dataset.posView||button.dataset.promoView,true));button.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;buttons[next].click();buttons[next].focus();});});
  activate(initial);return activate;
 }
 function initPos(){
  const action=$('mobilePosAction'),checkout=$('checkout');if(!action||!checkout)return;
  const update=()=>{const count=$('cart').querySelectorAll('.cart-item').length;setText($('mobilePosCartBadge'),String(count));setText($('mobilePosCount'),`${count} รายการ`);setText($('mobilePosTotal'),$('netTotal').textContent);setText(action,body.dataset.mobilePosView==='cart'?'ชำระเงิน':'ดูตะกร้า');action.disabled=checkout.disabled||!count;if($('mobilePosScan'))$('mobilePosScan').disabled=$('search').disabled;};
  const activate=tabs('[data-pos-view]','mobilePosView','products',update);
  action.addEventListener('click',()=>{if(action.disabled)return;if(body.dataset.mobilePosView==='cart'){if(!checkout.disabled)checkout.click();}else activate('cart',true);});
  observe([$('cartCount'),$('netTotal'),checkout,$('search')],update,true);
  const customer=document.querySelector('.pos-customer-grid');
  if(customer){const button=document.createElement('button');button.type='button';button.className='tkn-customer-toggle tkn-mobile-only';button.textContent='เพิ่มข้อมูลลูกค้า';button.setAttribute('aria-expanded','false');button.addEventListener('click',()=>{const open=body.dataset.customerOpen!=='true';body.dataset.customerOpen=String(open);button.setAttribute('aria-expanded',String(open));button.textContent=open?'ซ่อนข้อมูลลูกค้า':'เพิ่มข้อมูลลูกค้า';});customer.append(button);}
  const steppers=()=>{$('cart').querySelectorAll('.cart-controls>input[type=number]').forEach(input=>{const wrapper=document.createElement('div');wrapper.className='tkn-qty-stepper';input.before(wrapper);wrapper.append(input);input.setAttribute('aria-label','จำนวนสินค้า');for(const [delta,label] of [[-1,'ลดจำนวน'],[1,'เพิ่มจำนวน']]){const button=document.createElement('button');button.type='button';button.textContent=delta<0?'−':'+';button.setAttribute('aria-label',label);button.disabled=delta<0?Number(input.value)<=1:Number(input.value)>=Number(input.max);button.addEventListener('click',()=>{const next=Number(input.value)+delta;if(next<1||next>Number(input.max))return;input.value=String(next);input.dispatchEvent(new Event('change',{bubbles:true}));});delta<0?wrapper.prepend(button):wrapper.append(button);}});};
  new MutationObserver(schedule(steppers)).observe($('cart'),{childList:true});steppers();
 }
 function initPromotions(){
  const action=$('mobilePromoAction'),create=$('createPromoBtn');if(!action||!create)return;
  const update=()=>{const count=Number(($('selectedCount').textContent||'').replace(/[^0-9]/g,''))||0;setText($('mobilePromoCount'),`${count} รายการ`);setText(action,body.dataset.mobilePromoView==='editor'?'บันทึกโปรโมชั่น':'ตั้งราคา');action.disabled=!count||create.disabled;};
  const activate=tabs('[data-promo-view]','mobilePromoView','picker',update);
  action.addEventListener('click',()=>{if(action.disabled)return;if(body.dataset.mobilePromoView==='editor'){if(!create.disabled)create.click();}else activate('editor',true);});
  $('mobilePromoFilters').addEventListener('click',event=>{const open=body.classList.toggle('tkn-promo-filters-open');event.currentTarget.setAttribute('aria-expanded',String(open));});
  observe([$('selectedCount'),create],update,true);
  observe([$('message')],()=>{if(mobile.matches&&$('message').textContent&&$('message').classList.contains('error'))goTo($('message'));});
 }
 function initStock(){const status=$('cameraStatus');if(!status)return;observe([status,$('torchBtn')],()=>{body.classList.toggle('tkn-camera-active',status.classList.contains('active'));body.classList.toggle('tkn-camera-has-torch',!$('torchBtn').hidden);},true);document.addEventListener('tkn:stock-result',()=>{if(!mobile.matches)return;if(document.activeElement===$('manualCode'))$('manualCode').blur();requestAnimationFrame(()=>goTo($('resultPanel')));});}
 function initDashboard(){const fields=document.querySelector('.dashboard-date-range-inline');if(!fields)return;const button=document.createElement('button');button.type='button';button.id='mobileDashboardDates';button.className='tkn-mobile-only tkn-dashboard-date-toggle';button.textContent='เปลี่ยนช่วงวันที่';button.setAttribute('aria-expanded','false');fields.id='dashboardDateFields';button.setAttribute('aria-controls',fields.id);fields.before(button);function setOpen(open){body.dataset.dashboardFiltersOpen=String(open);button.setAttribute('aria-expanded',String(open));}button.addEventListener('click',()=>setOpen(body.dataset.dashboardFiltersOpen!=='true'));let applied=false;for(const id of ['applyDashboardRange','resetDashboardRange'])$(id)?.addEventListener('click',()=>{applied=true;});window.addEventListener('tkn-dashboard-loaded',()=>{if(applied){setOpen(false);applied=false;}});setOpen(false);}
 let initialWidth=innerWidth,baseline=innerHeight;
 function viewport(){const view=visualViewport,height=view?.height||innerHeight,editing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');if(Math.abs(innerWidth-initialWidth)>60){initialWidth=innerWidth;baseline=innerHeight;}if(!editing)baseline=Math.max(baseline,innerHeight);body.classList.toggle('tkn-keyboard-open',mobile.matches&&editing&&baseline-height>120);document.documentElement.style.setProperty('--tkn-viewport-h',height+'px');}
 visualViewport?.addEventListener('resize',viewport);window.addEventListener('resize',viewport);document.addEventListener('focusin',viewport);document.addEventListener('focusout',()=>setTimeout(viewport,80));viewport();
 let measuredDock=null,measuredFooter=null,dockObserver=null,footerObserver=null,lastDockHeight=0;
 function updateLayoutSpace(){
  const dock=document.querySelector('.tkn-mobile-dock'),footer=document.querySelector('.sp-actionbar');
  if(dock!==measuredDock){dockObserver?.disconnect();measuredDock=dock;if(dock&&typeof ResizeObserver==='function'){dockObserver=new ResizeObserver(()=>modalState());dockObserver.observe(dock);}}
  if(footer!==measuredFooter){footerObserver?.disconnect();measuredFooter=footer;if(footer&&typeof ResizeObserver==='function'){footerObserver=new ResizeObserver(()=>modalState());footerObserver.observe(footer);}}
  const root=document.documentElement;
  const actualDockHeight=mobile.matches&&dock?dock.getBoundingClientRect().height:0;if(actualDockHeight>0)lastDockHeight=actualDockHeight;
  const dockHeight=mobile.matches?(actualDockHeight||lastDockHeight||66):0;
  const dockValue=dockHeight+'px';if(root.style.getPropertyValue('--tkn-mobile-dock-offset')!==dockValue)root.style.setProperty('--tkn-mobile-dock-offset',dockValue);
  if(footer){const rect=footer.getBoundingClientRect(),bodyPadding=parseFloat(getComputedStyle(body).paddingBottom)||0;const space=Math.max(20,Math.ceil(rect.height+(rect.height?Math.max(0,innerHeight-rect.bottom):0)+20-bodyPadding))+'px';if(root.style.getPropertyValue('--tkn-sort-action-space')!==space)root.style.setProperty('--tkn-sort-action-space',space);}
 }
 const modalState=schedule(()=>{const active=[...document.querySelectorAll('dialog[open],.shift-lock-screen:not([hidden]),[role=dialog][aria-modal=true]')].some(node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';});if(body.classList.contains('tkn-modal-active')!==active)body.classList.toggle('tkn-modal-active',active);updateLayoutSpace();});
 window.addEventListener('resize',modalState);visualViewport?.addEventListener('resize',modalState);
 new MutationObserver(modalState).observe(body,{attributes:true,subtree:true,attributeFilter:['open','hidden','class','style'],childList:true});modalState();
 if(pageType==='pos')initPos();if(pageType==='promotions')initPromotions();if(pageType==='stock')initStock();if(pageType==='dashboard')initDashboard();
})();

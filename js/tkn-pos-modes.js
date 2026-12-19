(() => {
 'use strict';
 const bars=[...document.querySelectorAll('.tkn-pos-modes')];if(!bars.length)return;
 let access=null,eventOnly=false;
 const eventPermissions=['pos.sell','inventory.transfer','event.pos.use','event.access.assign'];
 function render(){
  const permissions=new Set(access?.permissions||[]),active=access?.is_active!==false,restricted=eventOnly||access?.event_only===true||access?.role==='event_cashier';
  const admin=['owner','admin'].includes(access?.role);
  const allowed={store:!!access&&active&&!restricted&&(admin||permissions.has('pos.use')),event:active&&(restricted||!!access&&(admin||eventPermissions.some(p=>permissions.has(p))))};
  for(const bar of bars)for(const link of bar.querySelectorAll('[data-pos-mode]')){
   const enabled=allowed[link.dataset.posMode];link.setAttribute('aria-disabled',String(!enabled));link.tabIndex=enabled?0:-1;
   if(enabled)link.setAttribute('href',link.dataset.target);else link.removeAttribute('href');
  }
 }
 function setAccess(value){if(!value)return;access=value;render();}
 function setEventOnly(value){eventOnly=value===true;render();}
 for(const bar of bars)bar.addEventListener('click',event=>{const link=event.target.closest('[data-pos-mode]');if(link&&(link.getAttribute('aria-disabled')==='true'||link.hasAttribute('aria-current')))event.preventDefault();});
 window.TKNPosModes=Object.freeze({setAccess,setEventOnly});
 window.addEventListener('tkn:access-ready',event=>setAccess(event.detail));
 async function load(){
  const client=window.supabaseClient;if(!client)return;
  const {data}=await client.auth.getSession(),id=data?.session?.user?.id;if(!id)return;
  eventOnly=bars[0].querySelector('[aria-current=page]')?.dataset.posMode==='event'&&localStorage.getItem('tkn_event_only_'+id)==='true';
  for(const [storage,key] of [[sessionStorage,'tkn_access_context_v3'],[localStorage,'tkn_access_context_shared_v4']]){try{const cached=JSON.parse(storage.getItem(key)||'null')?.data;if(cached?.user_id===id){setAccess(cached);break;}}catch{}}
  render();if(!navigator.onLine)return;
  try{const result=window.TKNAccessRequests?.read(client,data.session)||client.rpc('current_access_context').abortSignal(AbortSignal.timeout(15000));const {data:context,error}=await result;if(!error&&context?.user_id===id)setAccess(context);}catch{}
 }
 render();load().catch(()=>{});
})();

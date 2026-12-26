import {EventStore,money,uuid} from './event-pos-store.js';
import {EventHistory} from './event-history.js';
import {EventPrinter} from './event-printer.js';
import {initEventWorkspace} from './event-pos-workspace.js';
const $=id=>document.getElementById(id),store=new EventStore(),fmt=n=>Number(n||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2}),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={DRAFT:'เตรียมสินค้า',OPEN:'เปิดขาย',COUNTING:'รอตรวจนับคืน',CLOSED:'ปิดงานแล้ว'};
let owner='',catalog={events:[],branches:[],cashiers:[],can_manage:false,event_only:false},selected='',snapshot=null,local=null,allocation=new Map(),allocationRequest=null,createRequest=null,paying=false,syncing=false,online=false,workspaceMode='auto',choiceRequired=false,accessBlocked=false;
let accessCatalog=null,assignmentSelection=null,managerSelection=null;
let productMode=localStorage.getItem('tkn_event_product_mode')==='prices'?'prices':'catalog',saleView='products',paymentEvent='',lastSale=null;
let selectionEpoch=0,validatingEvent='',accessLoad=null,backgroundRefresh=null,backgroundAgain=false;
let cashierPrompted='',cashierAction='',cashierSubmitting=false,preparingTerminal=false;
let eventScope='active';
const eventGroup=event=>event.status==='CLOSED'?(event.archived_at?'archived':'closed'):'active';
const eventHistory=new EventHistory({rpc,current:()=>snapshot,onChanged:applyArchivedEvent,message});
const workspace=initEventWorkspace(renderSaleView);
const printer=new EventPrinter({onPrinted:async(bill,status)=>{if((await store.get(bill.event_id))?.owner_id===owner)await store.printed(bill.event_id,bill.id,status);},onError:error=>message('ส่งพิมพ์ไม่สำเร็จ กดพิมพ์บิลเดิมซ้ำได้ · '+(error.message||error),'error'),onClose:()=>workspace.focusSearch()});
async function applyArchivedEvent(next){
 const id=next.event.id;catalog.events=catalog.events.map(event=>event.id===id?{...event,...next.event}:event);
 if(selected===id){snapshot=next;if(local)await store.refresh(next);eventScope=eventGroup(next.event);await renderEvents();await render();}
 await loadCatalog();
}

function openCashierDialog(action=''){
 if(!selected||snapshot?.event.cashier_id!==owner)throw new Error('ต้องใช้บัญชีผู้ขายประจำงานนี้');
 cashierAction=action;cashierPrompted=selected;window.TKNLiveUI.text($('eventCashierEventName'),snapshot.event.name);window.TKNLiveUI.text($('eventCashierMessage'),'');
 window.TKNLiveUI.value($('eventEmployeeCode'),snapshot.cashier_profile?.employee_code||local?.cashier_verifier?.employee_code||'');$('eventCashierPin').value='';
 if(!$('eventCashierDialog').open)$('eventCashierDialog').showModal();$('eventCashierPin').focus();
}
function renderCashierAccess(){
 if(!snapshot)return;const self=snapshot.event.cashier_id===owner&&['DRAFT','OPEN'].includes(snapshot.event.status),cashier=store.cashierSession(selected);
 $('cashierAccessBar').hidden=!self;$('openEventCashier').hidden=!!cashier;$('lockEventCashier').hidden=!cashier;
 window.TKNLiveUI.text($('eventCashierName'),cashier?cashier.employee_code+' · '+cashier.display_name:'ยังไม่เปิดรหัสขาย');
 window.TKNLiveUI.text($('eventCashierHint'),cashier?'ยืนยันรหัสขายแล้ว · ตัดเฉพาะสต็อกที่เบิกมางานนี้':'ใช้รหัสพนักงานและ PIN ชุดเดียวกับที่ตั้งค่าไว้ก่อนเริ่มขาย');
 if(self&&local&&!local.sealed&&!cashier&&cashierPrompted!==selected)openCashierDialog();
}
const accessErrors={EVENT_ASSIGNMENT_PERMISSION_DENIED:'บัญชีนี้ไม่มีสิทธิ์มอบหมายผู้ขายในงานนี้',EVENT_DELEGATION_PERMISSION_DENIED:'เฉพาะผู้ดูแลที่มีสิทธิ์จัดการบัญชีและคลังของงานนี้เท่านั้นที่เพิ่มหรือถอนผู้มอบหมายได้',EVENT_ACCOUNT_MODE_PERMISSION_DENIED:'บัญชีนี้ไม่มีสิทธิ์เปลี่ยนรูปแบบบัญชีผู้ใช้',EVENT_ASSIGN_EVENT_ACCOUNT_ONLY:'ผู้ได้รับมอบหมายจัดงานเลือกได้เฉพาะบัญชี Event เท่านั้น',EVENT_PROTECTED_ACCOUNT:'ไม่สามารถเปลี่ยนบัญชีผู้ดูแลหรือบัญชีตัวเองจากหน้านี้',EVENT_ACCOUNT_UNAVAILABLE:'บัญชีนี้ยังไม่เปิดใช้งานหรือถูกปิดแล้ว',CLOSE_CASHIER_SHIFT_FIRST:'กรุณาปิดกะหน้าร้านของบัญชีนี้ก่อนเปลี่ยนให้ใช้เฉพาะ Event'};
const errors={EVENT_CLOSE_BEFORE_ARCHIVE:'กรุณาหยุดขาย ส่งบิล ตรวจนับคืน และปิดงานให้ครบก่อนจัดเก็บ',EVENT_ALREADY_PREPARED_ON_ANOTHER_DEVICE:'งานนี้มีเครื่องขายที่เตรียมไว้แล้ว ใช้เครื่องเดิมเพื่อป้องกันสต็อกชนกัน',EVENT_ASSIGNED_CASHIER_REQUIRED:'ให้บัญชีผู้ขายประจำงานเข้าสู่ระบบบนเครื่องที่จะนำไปขาย แล้วกดเตรียมขายออฟไลน์',EVENT_INSUFFICIENT_LOOSE_STOCK:'สต็อกนอกกล่องไม่พอ กรุณาเบิกสินค้าออกจากกล่องก่อน',EVENT_SEQUENCE_MISMATCH:'ลำดับบิลไม่ตรง กรุณาอัปเดตงานและส่งบิลอีกครั้ง',EVENT_DEVICE_ACCESS_DENIED:'เครื่องหรือบัญชีผู้ขายไม่ตรงกับงานนี้',EVENT_COUNT_MISMATCH:'จำนวนคืนรวมสูญเสียต้องเท่ากับยอดคงเหลือ',EVENT_FINISH_TERMINAL_FIRST:'ให้เครื่องขายกดหยุดขายและส่งบิลให้ครบก่อนตรวจนับคืน',EVENT_NOT_OPEN:'งานนี้หยุดขายแล้ว',EVENT_ACCESS_DENIED:'บัญชีนี้ไม่มีสิทธิ์เข้าถึงงานนี้',EVENT_PRODUCT_PRICE_OR_BASKET_CONFLICT:'SKU นี้เบิกไปแล้ว ต้องใช้ราคาและตะกร้าเดิม',EVENT_BILL_CONFLICT:'เลขบิลซ้ำแต่ข้อมูลไม่ตรง กรุณาสำรองบิลและตรวจสอบก่อนดำเนินการ'};
function message(text,type=''){const raw=text?.message||String(text||'');window.TKNLiveUI.text($('message'),Object.entries({...errors,...accessErrors}).find(([key])=>raw.includes(key))?.[1]||raw);$('message').className=type;}
function network(){const text=validatingEvent?'ข้อมูลในเครื่อง · กำลังอัปเดต':online?'ออนไลน์ · ส่งบิลเข้าส่วนกลางได้':'ออฟไลน์ · บิลเก็บในเครื่องนี้';window.TKNLiveUI.text($('network'),text);window.TKNLiveUI.text($('saleNetwork'),text);if($('saleNetwork').dataset.offline!==String(!online))$('saleNetwork').dataset.offline=String(!online);}
function storedUser(){try{const ref=new URL(window.SUPABASE_URL).hostname.split('.')[0],s=JSON.parse(localStorage.getItem('sb-'+ref+'-auth-token')||'null');return s?.user?.id||'';}catch{return '';}}
function denied(error){return ['42501','PGRST301','PGRST303'].includes(error?.code)||/EVENT_ACCESS_DENIED|EVENT_ACCOUNT_ONLY|PERMISSION_DENIED|Invalid JWT/.test(error?.message||'');}
function blockAccount(){store.lockCashier(selected);if($('eventCashierDialog').open)$('eventCashierDialog').close();$('eventCashierPin').value='';accessBlocked=true;selected='';local=null;snapshot=null;choiceRequired=true;closePayment();$('mobileSaleBar').hidden=true;$('eventArea').hidden=true;$('workspaceModes').hidden=true;window.TKNLiveUI.html($('eventCards'),'',{scope:selected});$('eventSelect').disabled=true;document.body.classList.remove('event-selling');renderAccountScope();message('บัญชีไม่มีสิทธิ์ขายหรือถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลแล้วอัปเดตงานอีกครั้ง','error');}
async function rpc(name,args={}){if(!navigator.onLine||!window.supabaseClient)throw new Error('ต้องเชื่อมต่ออินเทอร์เน็ตและเข้าสู่ระบบก่อนทำรายการนี้');const {data,error}=await window.supabaseClient.rpc(name,args).abortSignal(AbortSignal.timeout(15000));if(error)throw error;return data;}
async function ensureOfflineReady(){
 if(!('serviceWorker' in navigator)||!window.caches)throw new Error('เบราว์เซอร์นี้ยังไม่รองรับเครื่องขายออฟไลน์ กรุณาใช้ Chrome หรือ Edge ผ่าน HTTPS');
 const registration=await navigator.serviceWorker.register('./service-worker-v5.31.28.js');await registration.update();
 const worker=registration.installing||registration.waiting;
 if(worker&&worker.state!=='activated')await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('กำลังดาวน์โหลดระบบออฟไลน์ กรุณารอแล้วกดเตรียมเครื่องอีกครั้ง')),30000);const check=()=>{if(worker.state==='activated'){clearTimeout(timer);resolve();}else if(worker.state==='redundant'){clearTimeout(timer);reject(new Error('ดาวน์โหลดระบบออฟไลน์ไม่สำเร็จ กรุณาลองใหม่'));}};worker.addEventListener('statechange',check);check();});
 await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('ระบบออฟไลน์ยังไม่พร้อม กรุณาลองใหม่')),30000))]);
 const assets=['event-pos.html','js/event-pos.js','js/event-pos-store.js','js/tkn-live-ui.js','js/vendor/supabase-2.120.0.js','js/supabase-settings.js','js/supabase-config.js','js/tkn-hardware-client.js','css/event-pos.css','css/global-font.css','assets/tkn-company-logo.png','assets/fonts/sarabun/Sarabun-Regular.ttf','assets/fonts/sarabun/Sarabun-Bold.ttf'];
 for(const asset of assets)if(!await caches.match(new URL(asset,location.href).href,{ignoreSearch:true}))throw new Error('ยังดาวน์โหลดหน้าขายไม่ครบ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วลองเตรียมเครื่องอีกครั้ง');
}
function run(fn){return async event=>{try{await fn(event);}catch(error){message(error,'error');}};}
function eventList(){const byId=new Map(catalog.events.map(e=>[e.id,e]));return store.all().then(all=>{for(const e of all.filter(e=>e.owner_id===owner&&(!catalog.event_only||!online&&e.snapshot.event.cashier_id===owner)))if(!byId.has(e.id))byId.set(e.id,e.snapshot.event);return [...byId.values()];});}
function renderAccountScope(){
 if(!snapshot)$('eventStartPanel').hidden=true;
 window.TKNPosModes?.setEventOnly(catalog.event_only);
 window.TKNAppShell?.setEventOnly?.(catalog.event_only);
 const restricted=catalog.event_only===true;$('eventChoiceGate').hidden=!!selected||!choiceRequired;window.TKNLiveUI.text($('eventChoiceNote'),restricted?'บัญชีนี้ใช้ได้เฉพาะ POS Event กรุณาเลือกงานที่ได้รับมอบหมายก่อนขาย':'เลือกงานที่ได้รับมอบหมายจากรายการด้านล่าง สินค้าและสต็อกจะแยกตามงานที่เลือก');
 window.TKNLiveUI.text($('eventHome'),restricted?'เลือกงาน':'หน้าหลัก');$('eventHome').href=restricted?'./event-pos.html?choose=1':'./dashboard.html';$('eventLogoLink').href=$('eventHome').href;window.TKNLiveUI.text($('manageMode'),restricted?'บิล / ส่งข้อมูล':'จัดการงาน / บิล');document.body.classList.toggle('event-only-account',restricted);
}
async function renderEvents(){
 if(accessBlocked)return;const events=await eventList(),current=events.find(e=>e.id===selected);
 if(current)eventScope=eventGroup(current);
 const query=$('eventSearch').value.trim().toLocaleLowerCase('th-TH');
 const visible=events.filter(e=>eventGroup(e)===eventScope&&(!query||[e.name,e.code,e.location].some(value=>String(value||'').toLocaleLowerCase('th-TH').includes(query))));
 const options=current&&!visible.some(e=>e.id===current.id)?[current,...visible]:visible;
 window.TKNLiveUI.html($('eventSelect'),'<option value="">เลือกงาน Event</option>'+options.map(e=>'<option value="'+e.id+'">'+esc(e.name)+' · '+labels[e.status]+(e.archived_at?' · จัดเก็บแล้ว':'')+'</option>').join(''),{scope:selected});
 window.TKNLiveUI.value($('eventSelect'),selected);
 for(const button of $('eventScopes').querySelectorAll('[data-event-scope]')){
  const key=button.dataset.eventScope,active=key===eventScope;
  button.setAttribute('aria-pressed',String(active));button.classList.toggle('ghost',!active);
  window.TKNLiveUI.text(button,({active:'กำลังดำเนินงาน',closed:'จบงานแล้ว',archived:'จัดเก็บแล้ว'})[key]+' ('+events.filter(e=>eventGroup(e)===key).length+')');
 }
 window.TKNLiveUI.html($('eventCards'),visible.map(e=>'<button type="button" class="event-card '+(selected===e.id?'active':'')+'" data-event="'+e.id+'"><strong>'+esc(e.name)+'</strong><small>'+esc(e.location||'ไม่ระบุสถานที่')+' · '+labels[e.status]+'</small><span>ยอดส่งแล้ว ฿'+fmt(e.sales_total||0)+' · '+Number(e.bill_count||0)+' บิล</span></button>').join('')||'<p class="empty">'+(query?'ไม่พบงานตามคำค้น':eventScope==='archived'?'ยังไม่มีงานที่จัดเก็บ':eventScope==='closed'?'ยังไม่มีงานที่ปิดแล้ว':'ยังไม่มีงานที่กำลังดำเนินงาน')+'</p>',{scope:selected});
 $('newEvent').hidden=!catalog.can_manage;
}
async function loadCatalog(){const previous=catalog.event_only;let next;try{next=await rpc('event_catalog_v1');}catch(error){if(denied(error))blockAccount();throw error;}const previousCashier=$('cashier').value;catalog=next;accessBlocked=false;$('eventSelect').disabled=false;if(catalog.event_only&&!previous){choiceRequired=true;if(selected)await selectEvent('');}localStorage.setItem('tkn_event_only_'+owner,String(catalog.event_only===true));online=true;network();renderAccountScope();window.TKNLiveUI.html($('sourceBranch'),catalog.branches.map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join(''),{scope:selected});const options=catalog.cashiers.map(c=>`<option value="${c.id}">${c.event_only?'Event · ':''}${esc(c.name)}</option>`).join('');window.TKNLiveUI.html($('cashier'),options,{scope:selected});window.TKNLiveUI.value($('cashier'),catalog.cashiers.some(c=>c.id===previousCashier)?previousCashier:owner);await renderEvents();}
async function selectEvent(id,remote=true){
 if(accessBlocked)throw new Error('บัญชีไม่มีสิทธิ์ขาย กรุณาติดต่อผู้ดูแล');
 const epoch=++selectionEpoch,current=()=>selected===id&&selectionEpoch===epoch&&!accessBlocked;
 eventHistory.reset(id);printer.close();
 accessCatalog=null;assignmentSelection=null;managerSelection=null;$('sellerEventOnly').checked=false;$('managerEventOnly').checked=false;
 if(selected!==id){store.lockCashier(selected);cashierPrompted='';}if($('eventCashierDialog').open)$('eventCashierDialog').close();$('eventCashierPin').value='';
 closePayment();$('productDialog').close();$('mobileSaleBar').hidden=true;
 if(selected!==id){workspaceMode='auto';saleView='products';lastSale=null;window.TKNLiveUI.value($('scanCode'),'');}
 selected=id;local=null;snapshot=null;validatingEvent=remote&&navigator.onLine&&id?id:'';allocation.clear();allocationRequest=null;window.TKNLiveUI.html($('stockResults'),'',{scope:selected});window.TKNLiveUI.html($('allocationCart'),'',{scope:selected});$('eventArea').hidden=true;$('workspaceModes').hidden=true;document.body.classList.remove('event-selling');renderAccountScope();if(!id){await renderEvents();network();return;}
 const request=validatingEvent?rpc('event_snapshot_v1',{p_event_id:id}).then(data=>({data}),error=>({error})):null;
 const cached=await store.get(id);if(!current())return;local=cached;if(local?.owner_id!==owner)local=null;
 if(local){snapshot=local.snapshot;await renderEvents();if(!current())return;await render();if(!current())return;$('eventArea').hidden=false;network();}
 if(request){const {data,error}=await request;if(!current())return;validatingEvent='';if(error){if(denied(error)){local=null;snapshot=null;selected='';choiceRequired=true;closePayment();$('eventArea').hidden=true;$('workspaceModes').hidden=true;$('mobileSaleBar').hidden=true;document.body.classList.remove('event-selling');renderAccountScope();network();throw error;}online=false;if(!local)throw error;message('ใช้ข้อมูลที่เตรียมไว้ในเครื่อง · '+(error.message||'ส่วนกลางยังไม่พร้อม'));}else{snapshot=data;if(local){const state=await store.refresh(data);if(!current())return;local=state;snapshot=state.snapshot;}online=true;}}
 snapshot=snapshot||local?.snapshot;if(!snapshot){$('eventArea').hidden=true;throw new Error('ต้องเปิดงานนี้ขณะออนไลน์เพื่อดาวน์โหลดข้อมูลก่อน');}
 if(!current())return;
 localStorage.setItem('tkn_event_active_'+owner,id);await renderEvents();if(!current())return;await render();if(!current())return;$('eventArea').hidden=false;renderAccountScope();network();
}
function cartTotal(){return Object.entries(local?.cart||{}).reduce((n,[id,q])=>n+money(snapshot.items.find(p=>p.product_id===id)?.unit_price||0)*q,0)/100;}
function renderWorkspace(){
 const ready=!!local&&!local.sealed&&snapshot?.event.status==='OPEN'&&!!store.cashierSession(selected),selling=ready&&workspaceMode!=='manage';
 document.body.classList.toggle('event-selling',selling);$('workspaceModes').hidden=!snapshot;$('sellMode').disabled=!snapshot||!['DRAFT','OPEN'].includes(snapshot.event.status)||!!local?.sealed||preparingTerminal;$('sellMode').setAttribute('aria-pressed',String(selling));$('sellMode').setAttribute('aria-describedby','eventStartNote');window.TKNLiveUI.text($('sellMode'),ready?'กลับหน้าขาย':'เริ่มขาย Event');$('manageMode').setAttribute('aria-pressed',String(!selling));$('salesArea').hidden=!selling;$('sellScope').hidden=!selling;$('mobileSaleBar').hidden=!selling;if(!selling)closePayment();renderEventStart(selling,ready);renderSaleView();
 if(selected&&snapshot){const url=new URL(location.href);url.searchParams.delete('choose');url.searchParams.set('event',selected);url.searchParams.set('mode',selling?'sell':'manage');if(url.href!==location.href)history.replaceState(null,'',url);}
}
function eventHasStock(){return !!snapshot?.items?.some(item=>Number(item.remaining)>0);}
function renderEventStart(selling,ready){
 const eligible=!!snapshot&&['DRAFT','OPEN'].includes(snapshot.event.status);$('eventStartPanel').hidden=!eligible||selling;
 if(!eligible)return;let title='เริ่มขาย Event',note='',action='เริ่มขาย Event';
 if(local?.sealed){title='เครื่องนี้หยุดขายแล้ว';note='ส่งบิลที่ค้างให้ครบ แล้วตรวจนับคืนสินค้าเพื่อปิดงาน';action='ดูบิล / ส่งข้อมูล';}
 else if(snapshot.event.cashier_id!==owner){title='ใช้บัญชีผู้ขายที่ได้รับมอบหมาย';note='บัญชีนี้จัดการงานได้ แต่การเปิดรหัสขายต้องเข้าสู่ระบบด้วยบัญชีผู้ขายประจำงาน';action=snapshot.access?.can_assign?'ดูบัญชีผู้ขาย':'ดูรายละเอียดงาน';}
 else if(!local&&!eventHasStock()){title='เบิกสินค้าเข้างานก่อนเริ่มขาย';note=catalog.can_manage?'งานนี้ยังไม่มีสต็อกพร้อมขาย เลือกสินค้าและจำนวนในส่วนเบิกสินค้าเข้างาน แล้วกดยืนยันเบิก จากนั้นเปิดรหัสขายด้วย PIN เดิม':'งานนี้ยังไม่มีสต็อกพร้อมขาย ให้ผู้ดูแลเบิกสินค้าเข้างานก่อน แล้วกดอัปเดตงาน';action=catalog.can_manage?'เบิกสินค้าเข้างาน':'อัปเดตสต็อกงาน';}
 else if(!local){title='เปิดรหัสและเตรียมเครื่องขาย';note='ใช้รหัสพนักงานและ PIN เดิม ระบบจะเตรียมงานบนเครื่องนี้และพาเข้าหน้าขายให้ต่อเนื่อง';action='เปิดรหัสและเริ่มขาย';}
 else if(!ready){title='เปิดรหัสขายเพื่อเริ่มขาย';note='เครื่องนี้เตรียมสต็อกไว้แล้ว ยืนยันรหัสพนักงานและ PIN เดิมเพื่อเข้าหน้าขาย';action='เปิดรหัสขาย';}
 else{title='พร้อมกลับหน้าขาย';note='ใช้เฉพาะสินค้าและสต็อกที่เบิกเข้างานนี้';action='กลับหน้าขาย';}
 window.TKNLiveUI.text($('eventStartTitle'),preparingTerminal?'กำลังเตรียมเครื่องขาย…':title);window.TKNLiveUI.text($('eventStartNote'),note);window.TKNLiveUI.text($('eventStartAction'),action);$('eventStartAction').disabled=preparingTerminal;
}
function showEventSetup(target,note){
 workspaceMode='manage';renderWorkspace();if(note)message(note);
 const node=$(target);if(node&&!node.hidden){node.scrollIntoView({block:'start',behavior:'instant'});if(target==='allocationPanel')$('stockSearch').focus({preventScroll:true});}
}
async function beginEventSale(){
 if(preparingTerminal||cashierSubmitting)return;if(!snapshot||!selected)throw new Error('กรุณาเลือกงาน Event ก่อนเริ่มขาย');
 if(!['DRAFT','OPEN'].includes(snapshot.event.status)||local?.sealed){showEventSetup('historyPanel','งานนี้หยุดขายแล้ว กรุณาตรวจบิลและส่งข้อมูลให้ครบ');return;}
 if(snapshot.event.cashier_id!==owner){showEventSetup('assignmentPanel','ต้องใช้บัญชีผู้ขายที่ได้รับมอบหมายให้งานนี้เพื่อเปิดรหัสขาย');return;}
 if(!local&&!eventHasStock()){if(catalog.can_manage&&snapshot.event.status==='DRAFT')showEventSetup('allocationPanel','กรุณาเบิกสินค้าเข้างานก่อนเริ่มขาย');else{message('ให้ผู้ดูแลเบิกสินค้าเข้างานก่อน แล้วกดอัปเดตงาน');if(navigator.onLine)await refreshCurrent();}return;}
 if(!local){if(!navigator.onLine)throw new Error('กรุณาเชื่อมต่ออินเทอร์เน็ตเพื่อเตรียมเครื่องครั้งแรก');await prepareTerminal();return;}
 if(!store.cashierSession(selected)){openCashierDialog();return;}workspaceMode='sell';renderWorkspace();workspace.focusSearch();
}
async function loadEventAccess(){
 if(!snapshot?.access?.can_assign||!navigator.onLine)return;
 const id=selected,epoch=selectionEpoch;if(accessLoad?.id===id&&accessLoad.epoch===epoch)return accessLoad.promise;
 const promise=(async()=>{try{const data=await rpc('event_access_catalog_v3',{p_event_id:id});if(id===selected&&epoch===selectionEpoch&&snapshot){accessCatalog={...data,event_id:id};renderEventAccess();}}catch(error){if(id===selected&&epoch===selectionEpoch&&snapshot){accessCatalog=null;if(denied(error))snapshot.access={...snapshot.access,can_assign:false,can_delegate:false};renderEventAccess();}}})().finally(()=>{if(accessLoad?.promise===promise)accessLoad=null;});accessLoad={id,epoch,promise};return promise;
}
function renderEventAccess(){
 const e=snapshot.event,caps=accessCatalog?.capabilities||snapshot.access||{},ready=accessCatalog?.event_id===selected&&navigator.onLine,assign=!!caps.can_assign;
 $('eventAccessShortcut').hidden=!assign;$('assignmentPanel').hidden=!assign;$('managerAccessPanel').hidden=!caps.can_delegate;
 if(!assign)return;
 window.TKNLiveUI.text($('eventAccessNote'),!ready?'เชื่อมต่ออินเทอร์เน็ตและอัปเดตงานเพื่อมอบหมายสิทธิ์':e.status==='DRAFT'?'มอบหมายผู้ขายได้เฉพาะงานนี้ เปลี่ยนผู้ขายได้ก่อนเปิดงานเท่านั้น':'งานนี้เปิดขายแล้ว จึงเปลี่ยนผู้ขายไม่ได้ ผู้ดูแลยังถอนสิทธิ์มอบหมายงานได้');
 const candidates=accessCatalog?.cashiers||[],chosen=assignmentSelection||e.cashier_id;
 window.TKNLiveUI.html($('assignedCashier'),candidates.map(p=>`<option value="${p.id}">${esc(p.code||'')} · ${esc(p.name)}${p.event_only?' · Event เท่านั้น':''}</option>`).join('')+(!candidates.some(p=>p.id===e.cashier_id)?`<option value="${e.cashier_id}" disabled>บัญชีผู้ขายเดิม</option>`:''),{scope:selected});window.TKNLiveUI.value($('assignedCashier'),chosen);$('assignedCashier').disabled=!ready||e.status!=='DRAFT';$('saveAssignedCashier').disabled=!ready||e.status!=='DRAFT';
 const target=candidates.find(p=>p.id===chosen),canRestrict=ready&&e.status==='DRAFT'&&caps.can_restrict_accounts&&target&&!target.event_only&&!target.protected&&target.id!==owner;
 $('sellerEventOnlyLabel').hidden=!canRestrict;if(!canRestrict)$('sellerEventOnly').checked=false;
 const managers=accessCatalog?.manager_candidates||[];if(!managerSelection)managerSelection=managers[0]?.id||'';window.TKNLiveUI.html($('eventManagerUser'),managers.map(p=>`<option value="${p.id}">${esc(p.code||'')} · ${esc(p.name)}${p.event_only?' · Event เท่านั้น':''}</option>`).join(''),{scope:selected});window.TKNLiveUI.value($('eventManagerUser'),managerSelection);$('eventManagerUser').disabled=!ready;$('grantEventManager').disabled=!ready||!managerSelection;
 const manager=managers.find(p=>p.id===managerSelection);$('managerEventOnly').disabled=!ready||!manager||manager.event_only;if($('managerEventOnly').disabled)$('managerEventOnly').checked=false;
 window.TKNLiveUI.html($('eventManagerList'),(accessCatalog?.managers||[]).map(p=>`<div class="row"><div class="info"><b>${esc(p.code||p.name)}</b><small>${esc(p.name)} · มอบหมายผู้ขายเฉพาะงานนี้</small></div><button type="button" class="ghost" data-revoke-manager="${p.user_id}">ถอนสิทธิ์มอบหมาย</button></div>`).join('')||'<p class="note">ยังไม่ได้แต่งตั้งผู้มอบหมายสำหรับงานนี้</p>',{scope:selected});
}
async function render(){
 if(accessBlocked||!snapshot)return;const id=selected,state=await store.get(id);if(accessBlocked||selected!==id||!snapshot)return;local=state;if(local?.owner_id!==owner)local=null;
 renderCashierAccess();
 const e=snapshot.event,records=local?await store.bills(id):[];if(selected!==id||accessBlocked||!snapshot)return;const pending=records.filter(b=>b.status!=='SYNCED'),open=!!local&&!local.sealed&&e.status==='OPEN';
 window.TKNLiveUI.text($('eventTitle'),e.name);window.TKNLiveUI.text($('eventDetails'),[e.location,e.starts_on+' ถึง '+e.ends_on].filter(Boolean).join(' · '));window.TKNLiveUI.text($('eventStatus'),labels[e.status]);
 const total=Number(snapshot.summary?.total||0)+pending.reduce((n,b)=>n+b.payload.total,0),units=Object.values(local?.stock||Object.fromEntries(snapshot.items.map(p=>[p.product_id,Number(p.remaining)]))).reduce((a,b)=>a+b,0);
 window.TKNLiveUI.text($('sellStock'),units+' ชิ้น');window.TKNLiveUI.text($('sellPending'),pending.length+' บิล');
 if(snapshot.access?.can_assign&&!accessCatalog)void loadEventAccess();if(selected!==id||accessBlocked||!snapshot)return;renderEventAccess();
 window.TKNLiveUI.html($('stats'),[['ยอดขายงานนี้','฿'+fmt(total)],['บิลที่รอส่ง',pending.length],['สินค้าคงเหลือ',units+' ชิ้น'],['ส่งบิลล่าสุด',local?.last_sync?new Date(local.last_sync).toLocaleTimeString('th-TH'):'—']].map(([label,n])=>`<div class="stat" data-live-key="${esc(label)}"><span>${label}</span><strong>${esc(n)}</strong></div>`).join(''),{scope:selected});
 $('allocationPanel').hidden=!(catalog.can_manage&&e.status==='DRAFT');$('prepare').hidden=!(e.cashier_id===owner&&(e.status==='DRAFT'||e.status==='OPEN'&&!local));$('sync').hidden=!local;$('backup').hidden=!local;$('restoreLabel').hidden=!local;$('salesArea').hidden=!open;$('historyPanel').hidden=!local;
 $('countPanel').hidden=!(catalog.can_manage&&(e.status==='COUNTING'||e.status==='DRAFT'));$('finish').hidden=!local||e.status!=='OPEN';window.TKNLiveUI.text($('finish'),local?.sealed?'ส่งบิลและปิดเครื่องขายให้ครบ':'หยุดขายและส่งบิลปิดงาน');
 window.TKNLiveUI.text($('offlineNote'),local?`เครื่องนี้เตรียมไว้สำหรับงานนี้ · ${pending.length} บิลรอส่ง · หนึ่งงานใช้เครื่องขายหนึ่งเครื่อง เปิดหลายงานพร้อมกันได้จากคนละเครื่อง`:'เตรียมเครื่องขายด้วยบัญชีผู้ขายประจำงานก่อนออกสถานที่ ราคาขายจะถูกล็อกเมื่อเปิดงาน');
 if(local){
  const previous=$('basket').value,baskets=[...new Set(snapshot.items.map(p=>p.basket))];window.TKNLiveUI.html($('basket'),'<option value="">ทุกตะกร้า</option>'+baskets.map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join(''),{scope:selected});window.TKNLiveUI.value($('basket'),baskets.includes(previous)?previous:'');renderPrices();renderCart();
  window.TKNLiveUI.html($('billHistory'),records.slice(-30).reverse().map(b=>`<div class="row"><div class="info"><b>บิล ${String(b.sequence).padStart(6,'0')} · ฿${fmt(b.payload.total)}</b><small>${new Date(b.payload.sold_at).toLocaleString('th-TH')} · ${b.status==='SYNCED'?'ส่งแล้ว':'รอส่ง'} · ${b.print_status==='SUBMITTED'?'ส่งพิมพ์แล้ว':b.print_status==='BROWSER'?'เปิดหน้าพิมพ์แล้ว':'ยังไม่ส่งพิมพ์'}</small></div><button type="button" class="ghost" data-bill="${b.id}">ดู / พิมพ์ซ้ำ</button></div>`).join('')||'<p class="empty">ยังไม่มีบิลในเครื่องนี้</p>',{scope:selected});
 }
 window.TKNLiveUI.html($('counts'),snapshot.items.map(p=>`<div class="count-row" data-count="${p.product_id}"><div class="info"><b>${esc(p.name)}</b><small>${esc(p.product_code)} · ${esc(p.basket)} · คงเหลือ ${p.remaining}</small></div><label>คืน<input data-return type="number" min="0" max="${p.remaining}" step="1" value="${p.remaining}"></label><label>สูญเสีย<input data-loss type="number" min="0" max="${p.remaining}" step="1" value="0"></label></div>`).join(''),{scope:selected});
 renderWorkspace();eventHistory.render();
}
function available(p){return (local?.stock[p.product_id]||0)-(local?.cart[p.product_id]||0);}
function saleProducts(){const query=$('scanCode').value.trim().replace(/^TKN-P-/i,'').toLocaleLowerCase('th-TH');return snapshot.items.filter(p=>(!$('basket').value||p.basket===$('basket').value)&&(!query||[p.name,p.product_code,p.barcode].some(value=>String(value||'').toLocaleLowerCase('th-TH').includes(query))));}
function renderPrices(){const items=saleProducts(),groups=new Map();for(const p of items){const key=money(p.unit_price);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
 $('catalogMode').setAttribute('aria-pressed',String(productMode==='catalog'));$('priceMode').setAttribute('aria-pressed',String(productMode==='prices'));$('productGrid').hidden=productMode!=='catalog';$('priceButtons').hidden=productMode!=='prices';window.TKNLiveUI.text($('productCount'),items.length+' SKU');
 window.TKNLiveUI.html($('productGrid'),items.map(p=>`<button type="button" class="product-card" data-product="${p.product_id}" ${available(p)<=0?'disabled':''}><span class="product-card-code">${esc(p.product_code)}</span><b>${esc(p.name)}</b><small>${esc(p.basket)}</small><div><strong>฿${fmt(p.unit_price)}</strong><span class="stock-badge">${available(p)>0?'เหลือ '+available(p):'หมด'} ชิ้น</span></div></button>`).join('')||'<p class="empty">ไม่พบสินค้าที่เบิกเข้างานตามคำค้นนี้</p>',{scope:selected});
 window.TKNLiveUI.html($('priceButtons'),[...groups].sort((a,b)=>a[0]-b[0]).map(([price,items])=>`<button type="button" class="price-button" data-price="${price}" ${items.every(p=>available(p)<=0)?'disabled':''}><strong>฿${fmt(price/100)}</strong><span>${items.length===1?esc(items[0].name):'เลือกสินค้า · '+items.length+' SKU'}</span><small>เหลือ ${items.reduce((n,p)=>n+available(p),0)} ชิ้น</small></button>`).join('')||'<p class="empty">ไม่มีสินค้าในตะกร้านี้</p>',{scope:selected});
}
function renderSaleView(){
 $('salesArea').dataset.saleView=saleView;$('productsTab').setAttribute('aria-pressed',String(saleView==='products'));$('cartTab').setAttribute('aria-pressed',String(saleView==='cart'));window.TKNLiveUI.text($('goCheckout'),innerWidth>=768||saleView==='cart'?'ชำระเงิน':'ดูตะกร้า');
}
function renderCart(forceFields=false){const entries=Object.entries(local?.cart||{}),units=entries.reduce((n,[,q])=>n+q,0),total='฿'+fmt(cartTotal()),ready=!!entries.length&&!paying&&!local?.sealed&&snapshot?.event.status==='OPEN'&&!!store.cashierSession(selected);
 window.TKNLiveUI.html($('saleCart'),entries.map(([id,q])=>{const p=snapshot.items.find(x=>x.product_id===id);return `<div class="cart-row" data-live-key="${id}"><div class="info"><b>${esc(p.name)}</b><small>${esc(p.product_code)} · ฿${fmt(p.unit_price)} / ชิ้น</small></div><div class="qty"><button type="button" class="ghost" data-qty="${id}" data-delta="-1" aria-label="ลดจำนวน ${esc(p.name)}">−</button><input type="number" data-quantity="${id}" min="1" max="${local.stock[id]}" step="1" inputmode="numeric" value="${q}" aria-label="จำนวน ${esc(p.name)}"><button type="button" class="ghost" data-qty="${id}" data-delta="1" ${available(p)<=0?'disabled':''} aria-label="เพิ่มจำนวน ${esc(p.name)}">+</button></div><div class="cart-line-total"><strong>฿${fmt(money(p.unit_price)*q/100)}</strong><button type="button" class="remove-item" data-delete="${id}" aria-label="ลบ ${esc(p.name)}">ลบ</button></div></div>`;}).join('')||'<p class="empty">เลือกสินค้า กดราคา หรือสแกนเพื่อเริ่มขาย</p>',{scope:selected,preserveDrafts:!forceFields});
 window.TKNLiveUI.text($('cartCount'),entries.length+' รายการ');window.TKNLiveUI.text($('cartUnits'),units+' ชิ้น');window.TKNLiveUI.text($('cartBadge'),units);window.TKNLiveUI.text($('mobileSaleCount'),units+' ชิ้น · '+entries.length+' รายการ');window.TKNLiveUI.text($('mobileSaleTotal'),total);window.TKNLiveUI.text($('total'),total);$('checkoutSale').disabled=!ready;$('clearCart').disabled=!ready;$('goCheckout').disabled=!ready;window.TKNLiveUI.text($('pay'),$('autoPrint').checked?'รับเงินและพิมพ์':'รับเงินและบันทึก');
 $('saleSuccess').hidden=!!entries.length||!lastSale||lastSale.event_id!==selected;if(lastSale?.event_id===selected)window.TKNLiveUI.text($('lastSaleSummary'),`${lastSale.payload.receipt_no} · ยอด ฿${fmt(lastSale.payload.total)} · รับ ฿${fmt(lastSale.payload.received)} · ทอน ฿${fmt(lastSale.payload.received-lastSale.payload.total)}`);
 renderSaleView();updateChange();
}
function updateChange(){const total=cartTotal(),received=Number($('received').value),cents=money(received),valid=$('received').value!==''&&Number.isSafeInteger(cents)&&received>=total&&received<=999999999&&Math.abs(received*100-cents)<0.00001;
 window.TKNLiveUI.text($('paymentTotal'),'฿'+fmt(total));window.TKNLiveUI.text($('change'),'฿'+fmt(Math.max(0,received-total)));window.TKNLiveUI.text($('paymentWarning'),validatingEvent===selected?'กำลังตรวจสอบสิทธิ์ของงานนี้…':!$('received').value?'กรอกเงินรับหรือเลือกเงินพอดี':!valid?(received<total?'เงินรับยังขาด ฿'+fmt(total-received):'กรอกเงินรับให้ถูกต้อง ไม่เกินสองตำแหน่งทศนิยม'):'');$('pay').disabled=paying||!total||!valid||paymentEvent!==selected||local?.sealed||validatingEvent===selected||!store.cashierSession(selected);
}
function closePayment(){if($('paymentDialog').open)$('paymentDialog').close();paymentEvent='';window.TKNLiveUI.value($('received'),'');}
function openPayment(){if(!store.cashierSession(selected)){openCashierDialog();return;}if(paying||!cartTotal()||local?.sealed||snapshot?.event.status!=='OPEN')return;paymentEvent=selected;window.TKNLiveUI.text($('paymentEventName'),snapshot.event.name);updateChange();$('paymentDialog').showModal();$('received').focus();}
async function addProduct(id){const eventId=selected;await store.add(eventId,id,1);const state=await store.get(eventId);if(eventId!==selected)return;local=state;renderPrices();renderCart();message('');}
function renderAllocation(){ window.TKNLiveUI.html($('allocationCart'),[...allocation.values()].map(p=>`<div class="allocation-row" data-allocation="${p.product_id}"><div class="info"><b>${esc(p.name)}</b><small>${esc(p.product_code)} · นอกกล่อง ${p.outside_box_quantity}</small></div><label>จำนวน<input data-field="quantity" type="number" min="1" step="1" value="${p.quantity}"></label><label>ราคางาน<input data-field="unit_price" type="number" min="0.01" step="0.01" value="${p.unit_price}"></label><label>ตะกร้า<input data-field="basket" maxlength="80" value="${esc(p.basket)}"></label><button type="button" class="ghost" data-remove="${p.product_id}" aria-label="ลบ ${esc(p.name)}">×</button></div>`).join(''),{scope:selected});$('allocate').disabled=!allocation.size;}
async function synchronize(id=selected,announce=true){
 if(syncing)return false;syncing=true;$('sync').disabled=true;
 try{const state=await store.credentials(id,owner),records=await store.bills(id);for(const bill of records.filter(b=>b.status!=='SYNCED')){await rpc('event_sync_bill_v1',{p_event_id:id,p_device_id:state.device_id,p_secret:state.secret,p_bill:bill.payload});await store.acknowledge(id,bill.id);}
  const snap=await rpc('event_snapshot_v1',{p_event_id:id}),saved=await store.refresh(snap);online=true;if(id===selected){snapshot=saved.snapshot;await render();}if(announce)message('ส่งบิลครบแล้ว');return true;
 }finally{syncing=false;$('sync').disabled=false;network();}
}
async function refreshCurrent(){
 if(!navigator.onLine||!owner)return false;
 if(backgroundRefresh){backgroundAgain=true;return backgroundRefresh;}
 const id=selected,epoch=selectionEpoch;
 const promise=(async()=>{
  const pending=local?(await store.bills(id)).some(b=>b.status!=='SYNCED'):false;
  // Independent reads run together. Authorization and selection are checked before applying either result.
  const snapshotRequest=id&&!pending?rpc('event_snapshot_v1',{p_event_id:id}).then(data=>({data}),error=>({error})):null;
  await loadCatalog();if(accessBlocked||id!==selected||epoch!==selectionEpoch||!id)return false;
  if(pending&&!syncing){await synchronize(id,false);return true;}
  const response=snapshotRequest?await snapshotRequest:{data:await rpc('event_snapshot_v1',{p_event_id:id})};if(response.error)throw response.error;const next=response.data;if(accessBlocked||id!==selected||epoch!==selectionEpoch)return false;
  const cached=await store.get(id);let state=null;if(cached?.owner_id===owner)state=await store.refresh(next);
  if(accessBlocked||id!==selected||epoch!==selectionEpoch)return false;
  local=state;snapshot=state?.snapshot||next;online=true;await render();network();if(snapshot.access?.can_assign)void loadEventAccess();return true;
 })().catch(error=>{if(denied(error)){if(id===selected)blockAccount();}else if(id===selected){online=false;network();}throw error;}).finally(()=>{if(backgroundRefresh===promise)backgroundRefresh=null;if(backgroundAgain){backgroundAgain=false;queueMicrotask(()=>refreshCurrent().catch(()=>{}));}});
 backgroundRefresh=promise;return promise;
}
function showReceipt(b){printer.show(b);}
async function printBill(b,options){return printer.print(b,options);}

$('sellMode').onclick=run(beginEventSale);$('eventStartAction').onclick=run(beginEventSale);$('manageMode').onclick=()=>{workspaceMode='manage';renderWorkspace();};
$('catalogMode').onclick=()=>{productMode='catalog';localStorage.setItem('tkn_event_product_mode',productMode);renderPrices();};$('priceMode').onclick=()=>{productMode='prices';localStorage.setItem('tkn_event_product_mode',productMode);renderPrices();};
$('productsTab').onclick=()=>{saleView='products';renderSaleView();$('productsPanel').scrollIntoView({block:'start'});};$('cartTab').onclick=()=>{saleView='cart';renderSaleView();$('cartPanel').scrollIntoView({block:'start'});};$('goCheckout').onclick=()=>{if(innerWidth>=768||saleView==='cart')openPayment();else $('cartTab').click();};
$('checkoutSale').onclick=openPayment;$('cancelPayment').onclick=closePayment;$('paymentDialog').addEventListener('cancel',event=>{if(paying)event.preventDefault();else closePayment();});$('lastReceipt').onclick=()=>{if(lastSale?.event_id===selected)showReceipt(lastSale);};
$('eventAccessShortcut').onclick=run(async()=>{workspaceMode='manage';if(!accessCatalog)await loadEventAccess();renderWorkspace();renderEventAccess();$('assignmentPanel').scrollIntoView({block:'start',behavior:'instant'});});
$('assignedCashier').onchange=()=>{assignmentSelection=$('assignedCashier').value;$('sellerEventOnly').checked=false;renderEventAccess();};$('eventManagerUser').onchange=()=>{managerSelection=$('eventManagerUser').value;$('managerEventOnly').checked=false;renderEventAccess();};
$('saveAssignedCashier').onclick=run(async()=>{const id=selected;$('saveAssignedCashier').disabled=true;try{const data=await rpc('event_assign_seller_v3',{p_event_id:id,p_user_id:$('assignedCashier').value,p_event_only:$('sellerEventOnly').checked});if(selected===id){snapshot=data;accessCatalog=null;await loadCatalog();await render();message('บันทึกบัญชีผู้ขายประจำงานแล้ว');}}finally{if(selected===id)renderEventAccess();}});
$('grantEventManager').onclick=run(async()=>{const id=selected;$('grantEventManager').disabled=true;try{const data=await rpc('event_set_manager_v3',{p_event_id:id,p_user_id:$('eventManagerUser').value,p_enabled:true,p_event_only:$('managerEventOnly').checked});if(selected===id){accessCatalog={...data,event_id:id};$('managerEventOnly').checked=false;renderEventAccess();message('มอบสิทธิ์จัดผู้ขายเฉพาะ Event นี้แล้ว');}}finally{if(selected===id)renderEventAccess();}});
$('eventManagerList').onclick=run(async event=>{const button=event.target.closest('[data-revoke-manager]');if(!button)return;const id=selected;button.disabled=true;try{const data=await rpc('event_set_manager_v3',{p_event_id:id,p_user_id:button.dataset.revokeManager,p_enabled:false,p_event_only:false});if(selected===id){accessCatalog={...data,event_id:id};renderEventAccess();message('ถอนสิทธิ์มอบหมายสำหรับ Event นี้แล้ว');}}finally{if(button.isConnected)button.disabled=false;}});
const accountMenu=$('eventAccountMenu');
document.addEventListener('click',event=>{if(accountMenu.open&&!accountMenu.contains(event.target))accountMenu.open=false;});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&accountMenu.open){accountMenu.open=false;accountMenu.querySelector('summary').focus({preventScroll:true});}});
$('eventLogout').onclick=run(async()=>{accountMenu.open=false;const {error}=await window.supabaseClient.auth.signOut({scope:'local'});if(error)throw error;sessionStorage.removeItem('tkn_access_context_v3');localStorage.removeItem('tkn_access_context_shared_v4');location.replace('./index.html');});
$('newEvent').onclick=()=>{workspaceMode='manage';renderWorkspace();$('createPanel').hidden=false;$('eventName').focus();};$('cancelCreate').onclick=()=>{$('createPanel').hidden=true;};
$('createForm').onsubmit=run(async event=>{event.preventDefault();const fields={p_name:$('eventName').value.trim(),p_source_branch_id:$('sourceBranch').value,p_cashier_id:$('cashier').value,p_starts_on:$('startsOn').value,p_ends_on:$('endsOn').value,p_location:$('location').value.trim()},fingerprint=JSON.stringify(fields);if(createRequest?.fingerprint!==fingerprint)createRequest={fingerprint,id:uuid()};const result=await rpc('event_create_v1',{p_id:createRequest.id,...fields});$('createPanel').hidden=true;createRequest=null;eventScope='active';window.TKNLiveUI.value($('eventSearch'),'');await loadCatalog();await selectEvent(result.id);message('สร้างงานแล้ว เพิ่มสินค้าที่จะเบิกไปขายได้เลย');});
$('eventScopes').onclick=run(async event=>{const button=event.target.closest('[data-event-scope]');if(!button)return;const scope=button.dataset.eventScope;if(!['active','closed','archived'].includes(scope))return;eventScope=scope;if(selected)await selectEvent('');else await renderEvents();});
$('eventSearch').oninput=run(renderEvents);
document.addEventListener('tkn:event-history-receipt',event=>{if(event.detail?.event_id===selected)showReceipt(event.detail);});
$('eventSelect').onchange=run(e=>selectEvent(e.target.value));$('eventCards').onclick=run(e=>{const b=e.target.closest('[data-event]');if(b)return selectEvent(b.dataset.event);});$('refresh').onclick=run(async()=>{$('refresh').disabled=true;try{await refreshCurrent();message('อัปเดตงานแล้ว');}finally{$('refresh').disabled=false;}});
$('searchForm').onsubmit=run(async event=>{event.preventDefault();const data=await rpc('get_inventory_scope_v1',{p_branch_id:snapshot.event.source_branch_id,p_search:$('stockSearch').value.trim().replace(/^TKN-P-/i,''),p_page_size:100});const items=data.items.filter(p=>Number(p.outside_box_quantity)>0&&p.is_active!==false);window.TKNLiveUI.html($('stockResults'),items.map(p=>`<div class="row"><div class="info"><b>${esc(p.name)}</b><small>${esc(p.product_code)} · นอกกล่อง ${p.outside_box_quantity} · ฿${fmt(p.selling_price)}</small></div><button type="button" data-stock="${p.product_id}">เพิ่ม</button></div>`).join('')||'<p class="empty">ไม่พบสินค้านอกกล่องที่พร้อมเบิก</p>',{scope:selected});$('stockResults').onclick=event=>{const button=event.target.closest('[data-stock]');if(!button)return;const p=items.find(x=>x.product_id===button.dataset.stock);if(!allocation.has(p.product_id))allocation.set(p.product_id,{...p,quantity:1,unit_price:Number(p.selling_price)||20,basket:'ตะกร้า 1'});allocationRequest=null;renderAllocation();};});
$('allocationCart').oninput=e=>{const row=e.target.closest('[data-allocation]');if(row&&e.target.dataset.field){allocation.get(row.dataset.allocation)[e.target.dataset.field]=e.target.dataset.field==='basket'?e.target.value:Number(e.target.value);allocationRequest=null;}};
$('allocationCart').onclick=e=>{const b=e.target.closest('[data-remove]');if(b){allocation.delete(b.dataset.remove);allocationRequest=null;renderAllocation();}};
$('allocate').onclick=run(async()=>{if(!allocation.size)throw new Error('กรุณาเพิ่มสินค้า');const items=[...allocation.values()].map(p=>({product_id:p.product_id,quantity:p.quantity,unit_price:p.unit_price,basket:p.basket.trim()}));for(const p of items)if(!Number.isInteger(p.quantity)||p.quantity<=0||!p.basket||!Number.isFinite(p.unit_price)||p.unit_price<=0)throw new Error('ตรวจสอบจำนวนเต็ม ราคามากกว่า 0 และชื่อตะกร้า');allocationRequest=allocationRequest||uuid();$('allocate').disabled=true;try{await rpc('event_allocate_v1',{p_event_id:selected,p_request_id:allocationRequest,p_items:items});allocation.clear();allocationRequest=null;await selectEvent(selected);message('เบิกสินค้าเข้างานแล้ว ยอดคลังต้นทางถูกโอนเข้า Event');}finally{renderAllocation();}});
async function prepareTerminal(){
 if(preparingTerminal)return false;
 if(!local&&!eventHasStock()){showEventSetup('allocationPanel','กรุณาเบิกสินค้าเข้างานก่อนเริ่มขาย');return false;}
 if(!store.cashierSession(selected)){openCashierDialog('prepare');return false;}
 const id=selected,epoch=selectionEpoch,current=()=>selected===id&&selectionEpoch===epoch&&!accessBlocked;preparingTerminal=true;$('prepare').disabled=true;renderWorkspace();
 try{
  message('กำลังดาวน์โหลดและตรวจสอบหน้าขายออฟไลน์…');await ensureOfflineReady();
  if(!current())return false;
  const key='tkn_event_device_'+owner+'_'+id;let credentials;try{credentials=JSON.parse(localStorage.getItem(key)||'null');}catch{}
  if(!credentials){credentials={device:uuid(),secret:(uuid()+uuid()).replaceAll('-','')};localStorage.setItem(key,JSON.stringify(credentials));}
  const snap=await rpc('event_prepare_v1',{p_event_id:id,p_device_id:credentials.device,p_secret:credentials.secret});await store.prepare(snap,owner,credentials.device,credentials.secret);
  if(!current())return false;
  const state=await store.get(id);if(!current())return false;
  let persisted=false;try{persisted=!!(await navigator.storage?.persist?.());}catch{}
  if(!current())return false;
  workspaceMode='sell';snapshot=snap;local=state;await render();if(!current())return false;
  message(persisted?'เตรียมขายออฟไลน์แล้ว เปิดหน้านี้ไว้ก่อนออกงาน':'เตรียมขายออฟไลน์แล้ว แนะนำสำรองบิลระหว่างงาน และอย่าล้างข้อมูลเว็บไซต์');
  try{await loadCatalog();}catch(error){if(denied(error))throw error;if(current())message('เตรียมเครื่องขายแล้ว · อัปเดตรายการงานไม่สำเร็จ กดอัปเดตงานอีกครั้งเมื่อออนไลน์');}
  if(!current())return false;await render();return current();
 }catch(error){if(!current())return false;if(/EVENT_CASHIER_PIN_REQUIRED/.test(error.message)){store.lockCashier(id);openCashierDialog('prepare');const note='กรุณายืนยันรหัสขายอีกครั้งก่อนเตรียมเครื่อง';window.TKNLiveUI.text($('eventCashierMessage'),note);message(note);return false;}throw error;}
 finally{preparingTerminal=false;$('prepare').disabled=false;if(snapshot)renderWorkspace();}
}
$('prepare').onclick=run(prepareTerminal);
$('openEventCashier').onclick=run(()=>!local&&eventHasStock()?beginEventSale():openCashierDialog());
$('lockEventCashier').onclick=run(async()=>{closePayment();store.lockCashier(selected);$('salesArea').hidden=true;$('mobileSaleBar').hidden=true;cashierPrompted='';await render();});
function closeCashierDialog(){if(cashierSubmitting)return;$('eventCashierDialog').close();$('eventCashierPin').value='';cashierAction='';}
$('closeEventCashier').onclick=closeCashierDialog;$('eventCashierDialog').addEventListener('cancel',event=>{event.preventDefault();closeCashierDialog();});
$('eventCashierForm').onsubmit=async event=>{
 event.preventDefault();if(cashierSubmitting)return;const id=selected,epoch=selectionEpoch,action=cashierAction;cashierSubmitting=true;$('confirmEventCashier').disabled=true;window.TKNLiveUI.text($('eventCashierMessage'),'กำลังยืนยันรหัสขาย…');
 try{const profile=await store.unlockCashier(id,owner,$('eventEmployeeCode').value,$('eventCashierPin').value);if(selected!==id||selectionEpoch!==epoch)return;const state=await store.get(id);if(selected!==id||selectionEpoch!==epoch)return;snapshot.cashier_profile=profile;local=state;$('eventCashierDialog').close();cashierAction='';workspaceMode='sell';if(action==='prepare'){if(!await prepareTerminal())return;}else await render();if(selected===id&&selectionEpoch===epoch&&store.cashierSession(id))message('เปิดรหัสขายแล้ว · '+profile.employee_code+' · '+profile.display_name);}
 catch(error){if(selected!==id||selectionEpoch!==epoch)return;if($('eventCashierDialog').open)window.TKNLiveUI.text($('eventCashierMessage'),error.message||'ยืนยันรหัสขายไม่สำเร็จ');else{message(error,'error');$('message').scrollIntoView({block:'center',behavior:'instant'});}}
 finally{if(selected===id&&selectionEpoch===epoch||!$('eventCashierDialog').open)$('eventCashierPin').value='';cashierSubmitting=false;$('confirmEventCashier').disabled=false;}
};
$('basket').onchange=renderPrices;
$('scanCode').oninput=renderPrices;$('productGrid').onclick=run(async event=>{const button=event.target.closest('[data-product]');if(button)await addProduct(button.dataset.product);});
$('priceButtons').onclick=run(async e=>{const b=e.target.closest('[data-price]');if(!b)return;const items=saleProducts().filter(p=>money(p.unit_price)===Number(b.dataset.price)&&available(p)>0);if(items.length===1)return addProduct(items[0].product_id);if(!items.length)return;const eventId=selected;window.TKNLiveUI.text($('productDialogTitle'),'เลือกสินค้า · ฿'+fmt(Number(b.dataset.price)/100));window.TKNLiveUI.html($('productChoices'),items.map(p=>`<div class="row"><div class="info"><b>${esc(p.name)}</b><small>${esc(p.product_code)} · ${esc(p.basket)} · เหลือ ${available(p)}</small></div><button type="button" data-choice="${p.product_id}">เลือก</button></div>`).join(''),{scope:selected});$('productChoices').onclick=run(async e=>{const chosen=e.target.closest('[data-choice]');if(!chosen)return;if(selected!==eventId)throw new Error('เปลี่ยนงานแล้ว กรุณาเลือกราคาใหม่');await addProduct(chosen.dataset.choice);$('productDialog').close();});$('productDialog').showModal();});
$('closeProducts').onclick=()=>$('productDialog').close();$('saleCart').onclick=run(async e=>{const button=e.target.closest('[data-qty],[data-delete]');if(!button||paying)return;const id=selected;if(button.dataset.delete)await store.setQuantity(id,button.dataset.delete,0);else await store.add(id,button.dataset.qty,Number(button.dataset.delta));const state=await store.get(id);if(selected!==id)return;local=state;renderPrices();renderCart();});
$('saleCart').onchange=run(async event=>{const input=event.target.closest('[data-quantity]');if(!input)return;const id=selected;try{const quantity=Number(input.value);if(!input.value||!Number.isInteger(quantity)||quantity<1)throw new Error('กรอกจำนวนเต็มตั้งแต่ 1 ชิ้นขึ้นไป');await store.setQuantity(id,input.dataset.quantity,quantity);const state=await store.get(id);if(selected===id)local=state;}finally{if(selected===id){renderPrices();renderCart(true);}};});
$('scanForm').onsubmit=run(async e=>{e.preventDefault();const code=$('scanCode').value.trim().replace(/^TKN-P-/i,'').toLocaleLowerCase('th-TH');if(!code)return;const items=snapshot.items.filter(p=>[p.product_code,p.barcode].some(value=>String(value||'').toLocaleLowerCase('th-TH')===code));if(items.length!==1){if(!items.length&&saleProducts().length){productMode='catalog';renderPrices();message('แตะสินค้าที่ค้นพบเพื่อเพิ่มลงตะกร้า');return;}throw new Error(items.length?'บาร์โค้ดตรงหลาย SKU กรุณาเลือกจากรายการสินค้า':'สินค้านี้ไม่ได้เบิกมาในงานนี้');}await addProduct(items[0].product_id);window.TKNLiveUI.value($('scanCode'),'');renderPrices();workspace.focusSearch();});
$('received').oninput=updateChange;$('cashButtons').onclick=e=>{const b=e.target.closest('[data-cash]');if(b){window.TKNLiveUI.value($('received'),b.dataset.cash==='exact'?cartTotal():b.dataset.cash);updateChange();}};$('autoPrint').onchange=()=>{localStorage.setItem('tkn_event_auto_print',String($('autoPrint').checked));renderCart();};
$('clearCart').onclick=run(async()=>{if(!confirm('ยกเลิกรายการทั้งหมดในบิลนี้หรือไม่?'))return;const id=selected;await store.clear(id);const state=await store.get(id);if(selected!==id)return;local=state;closePayment();renderPrices();renderCart();});
$('paymentForm').onsubmit=run(async event=>{event.preventDefault();if(paying)return;if(!$('paymentDialog').open||paymentEvent!==selected)throw new Error('กรุณาเปิดหน้ารับเงินสำหรับงานที่เลือก');if(validatingEvent===selected)throw new Error('กำลังตรวจสอบสิทธิ์ของงานนี้ กรุณาลองอีกครั้ง');paying=true;const eventId=selected,received=$('received').value;renderCart();try{const bill=await store.checkout(eventId,received);closePayment();if(selected===eventId){lastSale=bill;saleView='products';window.TKNLiveUI.value($('scanCode'),'');await render();}message('บันทึกบิลในเครื่องแล้ว · '+bill.payload.receipt_no);if($('autoPrint').checked){try{await printBill(bill,{closeAfter:true});}catch(error){showReceipt(bill);printer.error(error);}}if(selected===eventId)await render();if(navigator.onLine)synchronize(eventId,false).catch(error=>message('บิลเก็บในเครื่องแล้ว รอส่งส่วนกลาง · '+(error.message||'')));}finally{paying=false;renderCart();}});
$('billHistory').onclick=run(async e=>{const b=e.target.closest('[data-bill]');if(b)showReceipt((await store.bills(selected)).find(x=>x.id===b.dataset.bill));});
$('sync').onclick=run(()=>synchronize());$('backup').onclick=run(async()=>{const blob=new Blob([JSON.stringify(await store.backup(owner),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='TKN-Event-Backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message('สำรองบิลของบัญชีนี้แล้ว ไฟล์ไม่มีรหัสผ่านหรือกุญแจเครื่องขาย');});
$('restore').onchange=run(async()=>{const file=$('restore').files[0];if(!file)return;if(file.size>50_000_000)throw new Error('ไฟล์สำรองใหญ่เกิน 50 MB');await store.restore(JSON.parse(await file.text()),owner);if(navigator.onLine)await synchronize();await selectEvent(selected,false);window.TKNLiveUI.value($('restore'),'');message('นำเข้าบิลแล้ว บิลเดิมจะไม่ถูกบันทึกซ้ำ');});
$('finish').onclick=run(async()=>{if(!confirm('หยุดขายงานนี้และส่งบิลทั้งหมดหรือไม่? หลังหยุดแล้วจะเพิ่มบิลใหม่ไม่ได้'))return;const state=await store.seal(selected);await render();if(!await synchronize())throw new Error('กำลังส่งบิล กรุณาลองปิดเครื่องขายอีกครั้งเมื่อส่งครบ');snapshot=await rpc('event_finish_v1',{p_event_id:selected,p_device_id:state.device_id,p_secret:state.secret,p_last_sequence:state.sequence});await store.refresh(snapshot);await loadCatalog();await render();message('ส่งบิลครบแล้ว พร้อมตรวจนับและคืนสินค้า');});
$('closeEvent').onclick=run(async()=>{const counts=[...$('counts').querySelectorAll('[data-count]')].map(row=>({product_id:row.dataset.count,returned:Number(row.querySelector('[data-return]').value),lost:Number(row.querySelector('[data-loss]').value)}));for(const i of counts){const p=snapshot.items.find(p=>p.product_id===i.product_id);if(!Number.isInteger(i.returned)||!Number.isInteger(i.lost)||i.returned<0||i.lost<0||i.returned+i.lost!==Number(p.remaining))throw new Error('จำนวนคืนรวมสูญเสียต้องตรงยอดคงเหลือของ '+p.name);}if(!confirm('ยืนยันปิดงานและคืนสต็อกเข้าคลังต้นทางหรือไม่?'))return;snapshot=await rpc('event_close_v1',{p_event_id:selected,p_counts:counts});if(local)await store.refresh(snapshot);await loadCatalog();await render();message('ปิดงานและคืนสต็อกแล้ว');});
store.channel&&(store.channel.onmessage=run(async e=>{if(e.data===selected&&snapshot)await render();}));
window.addEventListener('offline',()=>{online=false;network();});window.addEventListener('online',()=>{run(async()=>{await loadCatalog();for(const state of (await store.all()).filter(s=>s.owner_id===owner&&s.snapshot.event.status==='OPEN'))await synchronize(state.id,false);await refreshCurrent();})().catch(()=>{});});
window.addEventListener('storage',event=>{if(event.key?.startsWith('sb-')&&event.key.endsWith('-auth-token')&&storedUser()!==owner)location.reload();});
window.addEventListener('pageshow',event=>{if(event.persisted&&catalog.event_only)run(async()=>{choiceRequired=true;await selectEvent('');})();});
async function start(){
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./service-worker-v5.31.28.js').catch(()=>{});
 owner=storedUser();accountMenu.hidden=!owner;$('autoPrint').checked=localStorage.getItem('tkn_event_auto_print')!=='false';const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Bangkok'});window.TKNLiveUI.value($('startsOn'),day);window.TKNLiveUI.value($('endsOn'),day);
 if(!owner){$('loginRequired').hidden=false;window.TKNLiveUI.text($('network'),'ยังไม่ได้เข้าสู่ระบบ');return;}
 const params=new URLSearchParams(location.search),cached=(await store.all()).filter(e=>e.owner_id===owner);workspaceMode=params.get('mode')==='manage'?'manage':'auto';catalog.event_only=localStorage.getItem('tkn_event_only_'+owner)==='true'||cached.some(e=>e.snapshot.event_only===true);catalog.events=cached.map(e=>e.snapshot.event);
 choiceRequired=catalog.event_only===true||params.get('choose')==='1';const initial=choiceRequired?'':params.get('event')||localStorage.getItem('tkn_event_active_'+owner)||cached[0]?.id||'';selected=initial;renderAccountScope();await renderEvents();network();
 const opening=initial?selectEvent(initial).catch(error=>{if(!accessBlocked)message(error,'error');}):Promise.resolve();
 if(navigator.onLine){try{await loadCatalog();}catch(error){if(accessBlocked)return;online=false;message('เปิดข้อมูลในเครื่อง · '+(error.message||''));}}
 await opening;if(accessBlocked)return;renderAccountScope();network();
 if(choiceRequired&&!(await eventList()).length)message('ยังไม่มีงาน Event ที่ได้รับมอบหมาย กรุณาให้ผู้ดูแลกำหนดบัญชีผู้ขายในงานก่อน');
 if(!online&&!local)message('เครื่องนี้ยังไม่มีงานที่เตรียมขายออฟไลน์ กรุณาเชื่อมต่อแล้วเตรียมงานก่อน','error');
}
window.TKNEventPOS={store,synchronize,refresh:refreshCurrent,selected:()=>selected};
const backgroundTimer=setInterval(()=>{if(!document.hidden&&navigator.onLine&&!paying)refreshCurrent().catch(()=>{});},15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&navigator.onLine&&!paying)refreshCurrent().catch(()=>{});});
window.addEventListener('beforeunload',()=>clearInterval(backgroundTimer),{once:true});
start().catch(error=>message(error,'error'));

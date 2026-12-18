import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {createServer} from './serve.mjs';
const engine=process.argv.includes('--webkit')?'webkit':'chromium',server=createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await ({chromium,webkit})[engine].launch({headless:true});
const dir='test-results/event-touch';fs.mkdirSync(dir,{recursive:true});
const owner='10000000-0000-4000-8000-000000000001',device='20000000-0000-4000-8000-000000000001',eventId='30000000-0000-4000-8000-000000000001',otherEvent='30000000-0000-4000-8000-000000000002';
const user={id:owner,email:'event-touch@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{}};
const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:owner,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m=>m[1]))];
const profile={user_id:owner,employee_code:'EVTTOUCH',display_name:'ผู้ขายทดสอบมือถือ',is_active:true,credential_version:'touch-test-v1',verified_at:new Date().toISOString()};
const snapshot={event:{id:eventId,code:'EVT-TOUCH',name:'งาน Event ทดสอบมือถือ',cashier_id:owner,status:'OPEN',starts_on:'2026-12-18',ends_on:'2026-12-19',location:'บูธทดสอบ'},terminal:{device_id:device,user_id:owner,last_sequence:0},cashier_profile:profile,access:{can_assign:false,can_delegate:false},server_time:new Date().toISOString(),summary:{total:0},items:[20,20,150].map((price,n)=>({product_id:'40000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),product_code:['EVT-A','EVT-B','EVT-C'][n],barcode:'885000000000'+n,name:['ขนมกรอบรสต้นตำรับ ถุงเล็ก','ขนมกรอบรสเผ็ด ถุงเล็ก','ชุดของขวัญพรีเมี่ยมสำหรับงาน Event'][n],unit_price:price,basket:n===2?'พรีเมี่ยม':'คละราคา',remaining:10}))};
const otherSnapshot={...snapshot,event:{...snapshot.event,id:otherEvent,code:'EVT-OTHER',name:'งานอีกสถานที่'},terminal:{...snapshot.terminal,device_id:'20000000-0000-4000-8000-000000000002'}};
const errors=[],results=[],requests=[];let physicalPosts=0;
async function reachable(locator){await locator.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));return locator.evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.x>=0&&r.right<=innerWidth+1&&r.y>=0&&r.bottom<=innerHeight+1&&(hit===node||node.contains(hit));});}
async function workstation(width,height){
 const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true,timezoneId:'Asia/Bangkok',locale:'th-TH',serviceWorkers:engine==='chromium'?'allow':'block'});
 await context.addInitScript(({session,eventId})=>{localStorage.setItem('sb-event-touch-auth-token',JSON.stringify(session));localStorage.setItem('tkn_event_active_'+session.user.id,eventId);window.print=()=>{if(window.__printFailure)throw new Error('Test native print unavailable');(window.__nativePrints||=[]).push({html:document.getElementById('receiptPaper').innerHTML,style:document.getElementById('eventReceiptPrintStyle').textContent});};},{session,eventId});
 await context.route('**/js/supabase-settings.js*',route=>route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://event-touch.supabase.co',publishableKey:'sb_publishable_event_touch_fixture_123456'};"}));
 await context.route('https://event-touch.supabase.co/**',route=>{
  const req=route.request(),url=new URL(req.url()),name=url.pathname.split('/').pop(),payload=req.postDataJSON()||{};requests.push({name,payload});let data;
  if(url.pathname.startsWith('/auth/'))data=name==='user'?user:session;
  else if(name==='current_access_context')data={user_id:owner,role:'owner',is_active:true,full_name:'ผู้ขายทดสอบมือถือ',email:user.email,permissions};
  else if(name==='event_catalog_v1')data={events:[snapshot.event,otherSnapshot.event],branches:[],cashiers:[],can_manage:false,event_only:false};
  else if(name==='event_snapshot_v1')data=payload.p_event_id===otherEvent?otherSnapshot:snapshot;
  else if(name==='event_cashier_unlock_v1')data=payload.p_employee_code==='EVTTOUCH'&&payload.p_pin==='1234'?{ok:true,profile}:{ok:false,error:'CASHIER_PIN_INVALID'};
  else if(name==='tkn_public_app_settings')data={};
  else return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Unexpected test request '+name})});
  return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 });
 await context.route(new RegExp('^http:[/][/](?:127[.]0[.]0[.]1|localhost):1789[01][/]'),route=>{if(route.request().method()==='POST')physicalPosts++;return route.fulfill({status:503,body:'{}'});});
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
 await page.goto(base+'/offline.html');await page.evaluate(async({snapshot,otherSnapshot,owner,device})=>{const {EventStore}=await import('./js/event-pos-store.js'),s=new EventStore();await s.prepare(snapshot,owner,device,'fixture-secret');await s.prepare(otherSnapshot,owner,otherSnapshot.terminal.device_id,'other-fixture-secret');s.channel?.close();(await s.ready).close();},{snapshot,otherSnapshot,owner,device});
 await page.goto(base+'/event-pos.html');return {context,page};
}
async function unlock(page){await page.locator('#eventCashierDialog:visible').waitFor();await page.locator('#eventEmployeeCode').fill('EVTTOUCH');await page.locator('#eventCashierPin').fill('1234');assert.equal(await reachable(page.locator('#confirmEventCashier')),true);await page.locator('#confirmEventCashier').tap();await page.locator('#salesArea:visible').waitFor();await page.waitForFunction(()=>document.body.classList.contains('event-selling'));}
try{
 for(const [width,height] of [[320,800],[360,800],[390,844],[768,1024],[820,1180],[1024,768],[1180,820],[1194,834],[1376,1032],[1440,960]].filter(([width])=>!process.argv.some(a=>a.startsWith('--width='))||process.argv.includes('--width='+width))){
  const {context,page}=await workstation(width,height);
  try{
   await unlock(page);assert.notEqual(await page.evaluate(()=>document.activeElement.id),'scanCode','Touch startup leaves the search keyboard closed');
   assert.equal(await page.evaluate(()=>typeof window.ZXingBrowser.BrowserMultiFormatReader),'function','Offline barcode reader bundled');
   await page.locator('#eventPrintSettings').tap();await page.locator('#eventPrintDialog:visible').waitFor();assert.equal(await reachable(page.locator('#testEventPrint')),true);
   const paper=[390,768,1376].includes(width)?58:80;await page.locator('#eventPaperWidth').selectOption(String(paper));await page.locator('#testEventPrint').tap();await page.locator('#receiptDialog:visible').waitFor();await page.waitForFunction(()=>window.__nativePrints?.length===1);
   assert.equal(await page.evaluate(async()=> (await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length),0,'Printer test does not create a sale');await page.locator('#closeReceipt').tap();
   if(engine==='chromium'&&width===390){await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));});await context.setOffline(true);await page.reload();await unlock(page);}else await context.setOffline(true);
   const printsBeforeSale=await page.evaluate(()=>window.__nativePrints?.length||0);
   await page.locator('#priceMode').tap();await page.locator('[data-price="2000"]').tap();await page.locator('#productDialog:visible').waitFor();await page.locator('[data-choice="'+snapshot.items[0].product_id+'"]').tap();await page.locator('#catalogMode').tap();
   if(width===390){
    await page.evaluate(()=>{delete window.BarcodeDetector;if(!navigator.mediaDevices)Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{throw new Error('Use the simulated barcode reader in this browser test');}}});window.ZXingBrowser={...window.ZXingBrowser,BrowserCodeReader:{listVideoInputDevices:async()=>[{deviceId:'test-back',label:'back camera'}]},BrowserMultiFormatReader:class{async decodeFromVideoDevice(id,video,callback){window.__emitEventScan=code=>callback({getText:()=>code});return {stop(){window.__cameraStopped=true;}};}}};});
    await page.locator('#eventCamera').tap();await page.waitForFunction(()=>typeof window.__emitEventScan==='function');await page.evaluate(()=>window.__emitEventScan('TKN-P-EVT-C'));await page.waitForFunction(()=>window.__cameraStopped===true);
   }else{await page.locator('#scanCode').fill('TKN-P-EVT-C');await page.locator('#eventSearchButton').tap();}
   await page.waitForFunction(()=>document.getElementById('total').textContent==='฿170.00');
   if(width<768){await page.locator('#goCheckout').tap();await page.locator('#cartPanel:visible').waitFor();}
   else{const products=await page.locator('#productsPanel').boundingBox(),cart=await page.locator('#cartPanel').boundingBox();assert.ok(products.x+products.width<=cart.x+1,'Tablet products beside cart '+width);assert.equal(await page.locator('#goCheckout').textContent(),'ชำระเงิน');}
   await page.locator('[data-qty="'+snapshot.items[0].product_id+'"][data-delta="1"]').tap();await page.waitForFunction(()=>document.getElementById('total').textContent==='฿190.00');
   for(const button of await page.locator('#saleCart [data-delete]').all())assert.equal(await reachable(button),true,'Delete action reachable '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Workspace fits '+width);
   const bar=await page.locator('#mobileSaleBar').boundingBox();assert.ok(bar.x>=0&&bar.x+bar.width<=width+1);if(width>1024)assert.ok(bar.x>=280,'Action bar clears the shared sidebar');
   await page.screenshot({path:dir+'/'+engine+'-'+width+'-cart.png'});
   if(width===1180){await page.setViewportSize({width:820,height:1180});await page.waitForFunction(()=>document.getElementById('goCheckout').textContent==='ชำระเงิน');assert.equal(await page.locator('[data-quantity="'+snapshot.items[0].product_id+'"]').inputValue(),'2');await page.setViewportSize({width,height});}
   await page.locator('#goCheckout').tap();await page.locator('#paymentDialog:visible').waitFor();await page.locator('#received').fill('100');assert.equal(await page.locator('#pay').isDisabled(),true);await page.locator('#received').fill('250');assert.equal(await page.locator('#change').textContent(),'฿60.00');
   if([390,1194].includes(width)){await page.setViewportSize({width,height:420});await page.waitForFunction(()=>document.body.classList.contains('event-keyboard-open'));assert.equal(await page.locator('#mobileSaleBar').isVisible(),false);assert.equal(await reachable(page.locator('#received')),true,'Money field clears keyboard');assert.equal(await reachable(page.locator('#pay')),true,'Payment action clears keyboard');}
   const popup=await page.locator('#paymentDialog').boundingBox();assert.ok(popup.y>=0&&popup.y+popup.height<=([390,1194].includes(width)?421:height+1),'Payment fits visible viewport');
   await page.locator('#cancelPayment').tap();await page.setViewportSize({width,height});await page.locator('#received').evaluate(node=>node.blur());await page.waitForFunction(()=>!document.body.classList.contains('event-keyboard-open'));assert.equal(await page.locator('#total').textContent(),'฿190.00');
   await page.locator('#goCheckout').tap();await page.locator('#paymentDialog:visible').waitFor();await page.locator('[data-cash="exact"]').tap();
   if(width===390)await page.evaluate(()=>window.__printFailure=true);
   await page.locator('#paymentForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await page.locator('#receiptDialog:visible').waitFor();await page.waitForFunction(async()=> (await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length===1);
   if(width===390){await page.waitForFunction(()=>document.getElementById('message').textContent.includes('ส่งพิมพ์ไม่สำเร็จ'));assert.match(await page.locator('#eventPrintStatus').textContent(),/ส่งพิมพ์ไม่สำเร็จ/);await page.evaluate(()=>window.__printFailure=false);await page.locator('#printReceipt').tap();}
   await page.waitForFunction(count=>window.__nativePrints?.length===count,printsBeforeSale+1);assert.match(await page.locator('#receiptPaper').textContent(),/EVTTOUCH/);assert.match(await page.locator('#receiptPaper').textContent(),/190/);
   await page.waitForFunction(async()=> (await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected()))[0].print_status==='BROWSER');
   const saved=await page.evaluate(async otherEvent=>({here:await window.TKNEventPOS.store.get(window.TKNEventPOS.selected()),other:await window.TKNEventPOS.store.get(otherEvent),bills:await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())}),otherEvent);
   assert.equal(saved.bills.length,1);assert.equal(saved.bills[0].payload.total,190);assert.equal(saved.here.stock[snapshot.items[0].product_id],8);assert.equal(saved.here.stock[snapshot.items[2].product_id],9);assert.ok(Object.values(saved.other.stock).every(n=>n===10),'Other Event stock stays intact');
   await page.locator('#printReceipt').evaluate(button=>{button.click();button.click();});await page.waitForFunction(count=>window.__nativePrints.length===count,printsBeforeSale+2);assert.equal(await page.evaluate(async()=> (await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length),1,'Reprint and double tap never sell again');
   await page.emulateMedia({media:'print'});assert.equal(await page.locator('#receiptPaper').isVisible(),true);assert.equal(await page.locator('.event-header').isVisible(),false);assert.equal(await page.locator('.receipt-actions').isVisible(),false);assert.equal(await page.locator('#mobileSaleBar').isVisible(),false);
   if(engine==='chromium'&&[390,1194].includes(width)){const pdf=await page.pdf({path:dir+'/receipt-'+paper+'mm.pdf',preferCSSPageSize:true});const media=pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)/);assert.ok(media&&Math.abs(Number(media[1])-paper*72/25.4)<2,'PDF uses selected paper width');}
   await page.emulateMedia({media:'screen'});await page.screenshot({path:dir+'/'+engine+'-'+width+'-receipt.png'});
   if(width===1194){
    await page.locator('#receiptPrintSettings').tap();await page.locator('#eventPrintMode').selectOption('HARDWARE');await page.locator('#eventPaperWidth').selectOption('58');await page.locator('#eventPrintForm button[type=submit]').tap();
    await page.evaluate(()=>{window.TKNHardware={...window.TKNHardware,printRaw:async(data,options)=>{window.__rawPrint={data,options};return {transport:'MOCK'};}};});await page.locator('#printReceipt').tap();await page.waitForFunction(()=>!!window.__rawPrint);
    const raw=await page.evaluate(()=>window.__rawPrint),bytes=Buffer.from(raw.data,'base64');assert.deepEqual([...bytes.subarray(0,8)],[27,64,29,118,48,0,48,0],'58 mm raster uses 384 pixels');assert.equal(raw.options.paper_width_mm,58);assert.match(raw.options.job_name,/EVT-TOUCH-000001/);assert.equal(await page.evaluate(async()=> (await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length),1);
   }
   await page.locator('#closeReceipt').tap();await page.locator('#lastReceipt').tap();await page.locator('#receiptDialog:visible').waitFor();assert.match(await page.locator('#receiptPaper').textContent(),/EVT-TOUCH-000001/);
   results.push({width,height,paper,offlineSale:true,nativePrint:true,reprintWithoutSale:true,keyboard:[390,1194].includes(width),camera:width===390,hardware58:width===1194,offlineReload:engine==='chromium'&&width===390});console.log('PASS '+engine+' Event touch sale/print '+width+'x'+height);
  }catch(error){await page.screenshot({path:dir+'/'+engine+'-failure.png'}).catch(()=>{});console.log(JSON.stringify(await page.evaluate(()=>({width:innerWidth,message:document.getElementById('message')?.textContent,dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.id),prints:window.__nativePrints?.length||0}))));throw error;}finally{await context.close();}
 }
 assert.deepEqual(errors,[]);assert.equal(physicalPosts,0);assert.equal(requests.filter(r=>['event_sync_bill_v1','open_cashier_shift','create_pos_sale'].includes(r.name)).length,0);
 assert.ok(results.length>0);const single=process.argv.find(a=>a.startsWith('--width='));fs.writeFileSync(dir+'/'+engine+(single?'-'+single.split('=')[1]:'')+'.json',JSON.stringify({status:'passed',engine,results,physicalPrinterCommands:0,browserErrors:errors,apiFixtures:true},null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

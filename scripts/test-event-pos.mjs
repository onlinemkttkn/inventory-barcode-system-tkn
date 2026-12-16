import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {chromium} from 'playwright';
import {buildDatabase} from './build-database.mjs';
import {createServer} from './serve.mjs';
const db=new PGlite({extensions:{pgcrypto}}),server=createServer();let browser;
const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
const errors=[],rpcCalls=[],owner=randomUUID(),domain='event-test.supabase.co',b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const user={id:owner,email:'event-owner@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:owner,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
let loseResponse=false;
try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema extensions;
 create table auth.users(id uuid primary key default gen_random_uuid(),email text,raw_user_meta_data jsonb default '{}',last_sign_in_at timestamptz,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 alter default privileges in schema public grant all on tables to anon,authenticated;alter default privileges in schema public grant all on sequences to anon,authenticated;grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
 await db.exec(fs.readFileSync(buildDatabase().output,'utf8'));
 for(const file of fs.readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')&&!n.startsWith('20261212000100')).sort())await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'onlinetkn.mkt@gmail.com',now())",[owner]);await db.exec(fs.readFileSync('supabase/bootstrap-owner.sql','utf8'));
 const branch=await value("select id from public.branches where code='BR001'"),category=await value('select id from public.categories limit 1'),unit=await value('select id from public.units limit 1'),products=[];
 for(const [n,price] of [20,20,150].entries()){const id=await value('insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values($1,$1,$2,$3,$4,5,$5,true) returning id',['EVENT-BROWSER-'+n,['สินค้าเล็ก A','สินค้าเล็ก B','สินค้าพรีเมี่ยม'][n],category,unit,price]);products.push({id,price});await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,100)',[branch,id]);}
 const notAllocated=await value("insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values('EVENT-BROWSER-OUTSIDE','EVENT-BROWSER-OUTSIDE','สินค้าคลังที่ไม่ได้เบิก',$1,$2,5,20,true) returning id",[category,unit]);await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,100)',[branch,notAllocated]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true});
 async function workstation(width=1280,identity=null){const context=await browser.newContext({viewport:{width,height:900},locale:'th-TH',timezoneId:'Asia/Bangkok'}),accountUser=identity?.user||user,accountSession=identity?.session||session;
  await context.addInitScript(({session})=>{localStorage.setItem('sb-event-test-auth-token',JSON.stringify(session));Object.defineProperty(window,'TKNHardware',{configurable:true,get(){return this.__eventHardware;},set(v){this.__eventHardware={...v,printRaw:async(data,options)=>{if(window.__printFailure)throw new Error('mock printer unavailable');(window.__printJobs||=[]).push({data,options});return {transport:'MOCK'};}};}});window.print=()=>{window.__browserPrintCalls=(window.__browserPrintCalls||0)+1;};},{session:accountSession});
  await context.route(/https:\/\/(?:cdn.jsdelivr.net|unpkg.com)\/.*supabase-js.*/,route=>{const umd=fs.readFileSync('js/vendor/supabase-2.120.0.js','utf8');return route.fulfill({contentType:'text/javascript',body:route.request().url().includes('+esm')?umd+'\nexport const createClient=supabase.createClient;':umd});});
  await context.route('**/js/supabase-settings.js*',route=>route.fulfill({contentType:'text/javascript',body:`window.TKN_SUPABASE_CONFIG={url:'https://${domain}',publishableKey:'sb_publishable_event_test_key_123456'};`}));
  await context.route('https://'+domain+'/**',async route=>{const req=route.request(),u=new URL(req.url()),name=u.pathname.split('/').pop();let data;
   if(u.pathname.startsWith('/auth/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(name==='user'?accountUser:accountSession)});
   if(!u.pathname.includes('/rpc/'))return route.fulfill({status:404,body:'{}'});
   const args=req.postDataJSON()||{};rpcCalls.push({name,args});
   if(!/^[a-z][a-z0-9_]+$/.test(name))return route.fulfill({status:400,body:'{}'});
   try{data=await value(`select public.${name}(${Object.keys(args).map((key,n)=>key+'=> $'+(n+1)).join(',')})`,Object.values(args).map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):v));
    if(name==='event_sync_bill_v1'&&loseResponse){loseResponse=false;return route.abort('connectionreset');}
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   }catch(error){console.log('RPC rejection',name,error.message);return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:error.message,code:error.code})});}
  });
  // No command may reach the actual local printer services during this test.
  await context.route(/http:\/\/(?:127\.0\.0\.1|localhost):1789[01]\//,r=>r.fulfill({status:503,body:'{}'}));
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/event-pos.html');await page.locator(identity?'#eventChoiceGate:visible':'#newEvent:visible').waitFor();return {context,page};
 }
 const first=await workstation(),page=first.page,events=[];
 for(let n=0;n<3;n++){
  await page.locator('#newEvent').click();await page.locator('#eventName').fill('งานทดสอบ '+(n+1));await page.locator('#sourceBranch').selectOption(branch);await page.locator('#createForm button[type=submit]').click();await page.waitForFunction(name=>document.getElementById('eventTitle').textContent===name,'งานทดสอบ '+(n+1));await page.locator('#allocationPanel:visible').waitFor();
  const id=await page.evaluate(()=>window.TKNEventPOS.selected());events.push(id);
  await page.locator('#stockSearch').fill('EVENT-BROWSER');await page.locator('#searchForm button').click();await page.locator('[data-stock]').first().waitFor();
  for(const p of products)await page.locator(`[data-stock="${p.id}"]`).click();
  for(const row of await page.locator('[data-allocation]').all())await row.locator('[data-field=quantity]').fill('10');
  await page.locator('#allocate').click();await page.waitForFunction(()=>document.getElementById('message').textContent.includes('เบิกสินค้าเข้างานแล้ว'));
 }
 assert.equal(await page.locator('.event-card').count(),3);
 const other=await workstation(390),third=await workstation(320),stations=[first,other,third];
 for(let n=0;n<3;n++){const {page:p}=stations[n];await p.locator('#eventSelect').selectOption(events[n]);await p.locator('#prepare:visible').waitFor();await p.locator('#prepare').click();await p.locator('#salesArea:visible').waitFor();await p.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));});}
 console.log('PASS three events prepared on three isolated devices with independent allocated stock');
 for(const {page:p} of stations){assert.equal(await p.locator('body').evaluate(b=>b.classList.contains('event-selling')),true);assert.equal(await p.locator('#eventCards').isVisible(),false);assert.equal(await p.locator('#terminalTools').isVisible(),false);assert.match(await p.locator('#sellScope').textContent(),/ตัดเฉพาะสต็อกที่เบิกมางานนี้/);}
 for(const p of products)assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,p.id])),70);
 for(const {context,page:p} of stations){await context.setOffline(true);await p.reload();await p.locator('#salesArea:visible').waitFor();assert.equal(await p.evaluate(()=>navigator.onLine),false);}
 console.log('PASS offline reload including local SDK, catalog, Thai fonts and event page');
 await page.locator('#scanCode').fill('EVENT-BROWSER-OUTSIDE');await page.locator('#scanForm button').click();await page.waitForFunction(()=>document.getElementById('message').textContent.includes('ไม่ได้เบิกมาในงานนี้'));assert.equal(await page.locator('#total').textContent(),'฿0.00');
 const blocked=await page.evaluate(async id=>{const api=window.TKNEventPOS;try{await api.store.add(api.selected(),id,1);return false;}catch{return true;}},notAllocated);assert.equal(blocked,true);
 const over=await page.evaluate(async id=>{const api=window.TKNEventPOS;try{await api.store.add(api.selected(),id,11);return false;}catch{return true;}},products[0].id);assert.equal(over,true);
 console.log('PASS ready POS hides setup controls and rejects unallocated products and excess event quantities offline');
 await page.locator('[data-price="2000"]').click();await page.locator('#productDialog:visible').waitFor();await page.locator(`[data-choice="${products[0].id}"]`).click();await page.locator(`[data-qty="${products[0].id}"][data-delta="1"]`).click();await page.locator('[data-price="15000"]').click();await page.waitForFunction(()=>document.getElementById('total').textContent==='฿190.00');await page.locator('[data-cash="500"]').click();assert.equal(await page.locator('#change').textContent(),'฿310.00');
 await page.locator('#pay').click();await page.waitForFunction(()=>window.__printJobs?.length===1);await page.waitForFunction(()=>!document.getElementById('receiptDialog').open);assert.equal((await page.evaluate(()=>window.__printJobs[0].data)).length>2000,true);
 assert.equal(await page.evaluate(async()=>Object.values((await window.TKNEventPOS.store.get(window.TKNEventPOS.selected())).stock).reduce((a,b)=>a+b,0)),27);
 assert.equal(await other.page.evaluate(async()=>Object.values((await window.TKNEventPOS.store.get(window.TKNEventPOS.selected())).stock).reduce((a,b)=>a+b,0)),30);
 await other.page.locator('[data-price="15000"]').click();await other.page.locator('[data-cash="exact"]').click();await other.page.evaluate(()=>window.__printFailure=true);await other.page.locator('#pay').click();await other.page.waitForFunction(()=>document.getElementById('message').textContent.includes('ส่งพิมพ์ไม่สำเร็จ'));assert.equal(await other.page.evaluate(async()=>(await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length),1);await other.page.evaluate(()=>window.__printFailure=false);await other.page.locator('#printReceipt').click();await other.page.waitForFunction(()=>window.__printJobs?.length===1);assert.equal(await other.page.evaluate(async()=>(await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).length),1);await other.page.locator('#closeReceipt').click();
 console.log('PASS mixed prices, ambiguous-price SKU choice, exact SKU stock, Thai raster printing and retry without a duplicate sale');
 // Two concurrent checkout attempts consume the durable cart only once.
 await third.page.locator('[data-price="15000"]').click();const results=await third.page.evaluate(async()=>{const api=window.TKNEventPOS;return (await Promise.allSettled([api.store.checkout(api.selected(),150),api.store.checkout(api.selected(),150)])).map(r=>r.status);});assert.deepEqual(results.sort(),['fulfilled','rejected']);
 await page.reload();await page.locator('#salesArea:visible').waitFor();assert.equal(await page.locator('#billHistory [data-bill]').count(),1);
 const backup=await page.evaluate(()=>window.TKNEventPOS.store.backup(localStorage.getItem('sb-event-test-auth-token')?JSON.parse(localStorage.getItem('sb-event-test-auth-token')).user.id:''));assert.ok(!JSON.stringify(backup).includes('secret'));await page.evaluate(async backup=>{const api=window.TKNEventPOS;await api.store.restore(backup,backup.owner_id);},backup);assert.equal(await page.locator('#billHistory [data-bill]').count(),1);
 console.log('PASS atomic concurrent checkout, browser restart persistence and duplicate backup restore');
 for(const station of stations)await station.page.locator('#manageMode').click();
 loseResponse=true;for(const station of stations)await station.context.setOffline(false);
 await page.waitForFunction(()=>document.getElementById('network').textContent.includes('ออนไลน์'));
 await page.locator('#sync').click();await page.waitForFunction(()=>document.getElementById('stats').textContent.includes('บิลที่รอส่ง0'));
  for(const station of [other,third]){await station.page.locator('#sync').click();await station.page.waitForFunction(async()=>{const api=window.TKNEventPOS;return !(await api.store.bills(api.selected())).some(b=>b.status!=='SYNCED');});}
 const report=await value('select public.event_catalog_v1()');assert.equal(report.events.reduce((n,e)=>n+Number(e.bill_count),0),3);assert.equal(report.events.reduce((n,e)=>n+Number(e.sales_total),0),490);
 for(const p of products)assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,p.id])),70,'Syncing event bills must not deduct the source warehouse again');
 assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,notAllocated])),100);
 console.log('PASS reconnection, lost sync response, idempotent retry and correct consolidated sales');
 page.on('dialog',d=>d.accept());await page.locator('#finish').click();await page.locator('#countPanel:visible').waitFor();await page.locator('#closeEvent').click();await page.waitForFunction(()=>document.getElementById('eventStatus').textContent.includes('ปิดงานแล้ว'));assert.equal(await page.locator('#salesArea').isVisible(),false);
 assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,products[0].id])),78);
 assert.equal((await value('select public.event_snapshot_v1($1)',[events[1]])).event.status,'OPEN');
 console.log('PASS freeze, full sync, counted returns and closing one event without closing the other two');
 fs.mkdirSync('test-results/event-pos',{recursive:true});
 await third.page.locator('#sellMode').click();
 for(const width of [320,390,768,1280]){await third.page.setViewportSize({width,height:844});await third.page.locator('#refresh').click();await third.page.locator('#refresh:not([disabled])').waitFor();await third.page.locator('#salesArea:visible').waitFor();await third.page.locator('.price-button').first().waitFor();assert.ok(await third.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+width);await third.page.evaluate(()=>document.fonts.ready);await third.page.screenshot({path:`test-results/event-pos/layout-${width}.png`,fullPage:true});}
 assert.deepEqual(errors,[]);fs.writeFileSync('test-results/event-pos/results.json',JSON.stringify({status:'passed',events:3,devices:3,readyPOS:true,allocatedStockOnly:true,unallocatedProductsBlocked:true,sourceWarehouseUnchangedAfterSales:true,offlineReload:true,mixedPrices:true,atomicCheckout:true,lostSyncResponse:true,receiptRaster:true,realPrinterTested:false,widths:[320,390,768,1280],rpcCalls:rpcCalls.length},null,2));
 console.log('PASS mobile layouts at 320/390/768 and desktop 1280; no browser errors; physical printing mocked');
 // A real Event-only database role must land at a chooser and cannot use retail POS.
 for(const s of stations)await s.context.close();
 await db.exec('reset role');const eventUserId=await value("insert into auth.users(email,email_confirmed_at) values('event-browser@staff.tkn.local',now()) returning id");await db.exec('set role authenticated');
 await value("select public.admin_save_employee_v1($1,'EVBROWSER','พนักงาน Event ทดสอบ','event_cashier',null,'1234',0,false,true,'event-browser@staff.tkn.local')",[eventUserId]);
 const eventId=randomUUID();await value("select public.event_create_v1($1,'งานบัญชี Event เท่านั้น',$2,$3,current_date,current_date,'')",[eventId,branch,owner]);await value('select public.event_allocate_v1($1,$2,$3)',[eventId,randomUUID(),JSON.stringify([{product_id:products[0].id,quantity:3,unit_price:20,basket:'ตะกร้า Event'}])]);
 const assigning=await workstation();await assigning.page.locator('#eventSelect').selectOption(eventId);await assigning.page.locator('#assignmentPanel:visible').waitFor();await assigning.page.locator('#assignedCashier').selectOption(eventUserId);await assigning.page.locator('#saveAssignedCashier').click();await assigning.page.waitForFunction(()=>document.getElementById('message').textContent.includes('บันทึกบัญชีผู้ขายประจำงานแล้ว'));await assigning.context.close();
 await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[eventUserId]);await db.exec('set role authenticated');
 const eventUser={...user,id:eventUserId,email:'event-browser@staff.tkn.local'},eventSession={...session,user:eventUser,access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:eventUserId,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture'},restricted=await workstation(390,{user:eventUser,session:eventSession}),rp=restricted.page;
 assert.equal(await rp.locator('.event-card').count(),1);assert.equal(await rp.locator('#eventSelect').inputValue(),'');assert.equal(await rp.locator('#salesArea').isVisible(),false);assert.equal(await rp.locator('#newEvent').isVisible(),false);assert.equal(await rp.locator('#eventHome').getAttribute('href'),'./event-pos.html?choose=1');
 await rp.locator('#eventSelect').selectOption(eventId);await rp.locator('#prepare:visible').waitFor();await rp.locator('#prepare').click();await rp.locator('#salesArea:visible').waitFor();await restricted.context.setOffline(true);await rp.reload();await rp.locator('#eventChoiceGate:visible').waitFor();assert.equal(await rp.locator('#salesArea').isVisible(),false);await rp.locator('[data-event="'+eventId+'"]').click();await rp.locator('#salesArea:visible').waitFor();await rp.locator('[data-price="2000"]').click();await rp.waitForFunction(()=>document.getElementById('total').textContent==='฿20.00');await rp.locator('[data-cash="exact"]').click();await rp.locator('#pay').click();await rp.waitForFunction(()=>window.__printJobs?.length===1);
 await restricted.context.setOffline(false);await rp.waitForFunction(async()=>!(await window.TKNEventPOS.store.bills(window.TKNEventPOS.selected())).some(b=>b.status!=='SYNCED'));
 await rp.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await rp.locator('#eventChoiceGate:visible').waitFor();assert.equal(await rp.locator('#salesArea').isVisible(),false);
 for(const target of ['pos.html','dashboard.html','users-admin.html']){await rp.goto(base+'/'+target);await rp.waitForURL(/event-pos\.html/);await rp.locator('#eventChoiceGate:visible').waitFor();assert.equal(await rp.locator('#eventSelect').inputValue(),'');}
 await db.exec('reset role');await db.query('update public.profiles set is_active=false where id=$1',[eventUserId]);await db.query('update public.app_user_roles set is_active=false where user_id=$1',[eventUserId]);await db.exec('set role authenticated');await rp.locator('#refresh').click();await rp.waitForFunction(()=>document.getElementById('eventSelect').disabled);assert.equal(await rp.locator('#salesArea').isVisible(),false);assert.equal(await rp.locator('.event-card').count(),0);
 assert.deepEqual(errors,[]);const accountReport=JSON.parse(fs.readFileSync('test-results/event-pos/results.json','utf8'));Object.assign(accountReport,{eventOnlyAccount:true,mandatoryEventSelection:true,restrictedRoleOfflineSaleAndSync:true,retailAndAdminRedirect:true});fs.writeFileSync('test-results/event-pos/results.json',JSON.stringify(accountReport,null,2));
 console.log('PASS Event-only login landing, explicit selection after offline reload, assigned stock sale and sync, and retail/dashboard/admin redirects');
}catch(error){console.error(error);for(const c of browser?.contexts()||[])for(const p of c.pages()){console.error(await p.locator('#message').textContent().catch(()=>''));console.error(await p.locator('#eventStatus').textContent().catch(()=>''));}console.error(errors);process.exitCode=1;}
finally{await browser?.close();if(server.listening)await new Promise(r=>server.close(r));await db.close();}

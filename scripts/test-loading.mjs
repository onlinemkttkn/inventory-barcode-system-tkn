import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';

// Concurrent startup checks share one unfinished read; refreshes and sessions remain independent.
const fixtureWindow={TKN_SUPABASE_CONFIG:{url:'https://loading-test.supabase.co',publishableKey:'sb_publishable_loading_fixture_12345'}};
vm.runInNewContext(fs.readFileSync('js/supabase-config.js','utf8'),{window:fixtureWindow,URL,atob,AbortSignal});
const queued=[],client={rpc(){return {abortSignal(signal){assert.ok(signal);return new Promise((resolve,reject)=>queued.push({resolve,reject}));}};}},sessionA={access_token:'session-a'},sessionB={access_token:'session-b'},reader=fixtureWindow.TKNAccessRequests;
const first=reader.read(client,sessionA),same=reader.read(client,sessionA);assert.equal(first,same);assert.equal(queued.length,1);
const forced=reader.read(client,sessionA,{force:true}),other=reader.read(client,sessionB);assert.equal(queued.length,3);assert.notEqual(first,forced);assert.notEqual(first,other);
queued[0].resolve({data:{role:'owner'}});queued[1].resolve({data:{role:'cashier'}});queued[2].resolve({data:{role:'event_cashier'}});assert.equal((await first).data.role,'owner');assert.equal((await forced).data.role,'cashier');await other;
const fresh=reader.read(client,sessionA);assert.equal(queued.length,4);queued[3].resolve({data:{is_active:false}});assert.equal((await fresh).data.is_active,false);
const failed=reader.read(client,sessionA);queued[4].reject(new Error('Temporary network failure'));await assert.rejects(failed,/Temporary/);const retry=reader.read(client,sessionA);queued[5].resolve({data:{is_active:true}});assert.equal((await retry).data.is_active,true);
console.log('PASS access request sharing, forced refresh, session isolation, no completed-response cache and error retry');

// Only immutable local SDK/reader files use cache-first. API and app code keep fresh reads.
const handlers={},stored=new Map();let networkReads=0;
const sw={importScripts(){},self:{TKN_APP_VERSION:'test',location:{origin:'https://app.example.test'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{claim:async()=>{}},skipWaiting:async()=>{}},URL,Request,
 caches:{open:async()=>({match:async req=>stored.get(new URL(req.url).pathname)?.clone(),put:async(req,res)=>stored.set(new URL(req.url).pathname,res),addAll:async()=>{}}),match:async()=>null},fetch:async()=>{networkReads++;return new Response('fresh');},Response};
vm.runInNewContext(fs.readFileSync('service-worker-v5.31.28.js','utf8'),sw);
async function workerGet(path,destination='script'){let response;handlers.fetch({request:{method:'GET',url:'https://app.example.test'+path,destination},respondWith:value=>response=value});return response?await response:null;}
await workerGet('/js/vendor/supabase-2.120.0.js?v=first');await workerGet('/js/vendor/supabase-2.120.0.js?v=second');assert.equal(networkReads,1);
await workerGet('/js/event-pos.js');await workerGet('/js/event-pos.js');assert.equal(networkReads,3);assert.equal(await workerGet('/rest/v1/rpc/current_access_context'),null);
console.log('PASS immutable vendor cache, network-first app updates and API cache exclusion');

const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
const user={id:'10000000-0000-4000-8000-000000000001',email:'loading@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}},b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const session={user,access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m=>m[1]))],access={user_id:user.id,email:user.email,full_name:'ผู้ทดสอบความเร็ว',role:'owner',is_active:true,permissions};
const event={id:'20000000-0000-4000-8000-000000000001',name:'งานทดสอบโหลดข้อมูล',code:'LOAD-1',status:'DRAFT',cashier_id:user.id,starts_on:'2026-12-19',ends_on:'2026-12-20'},snapshot={event,items:[],access:{can_assign:false},summary:{total:0},server_time:new Date().toISOString()};
const product={id:'30000000-0000-4000-8000-000000000001',product_code:'LOAD-1',name:'สินค้าทดสอบความเร็ว',category_name:'อุปกรณ์',selling_price:100,cost_price:40,total_stock_quantity:10,minimum_stock:1,is_active:true};
const errors=[],writes=[],results=[];
try{
 for(const route of ['event-pos.html?choose=1','pos.html','products-admin.html','dashboard.html']){
  let accessCalls=0,externalSDK=0,releaseCamera,releaseMetadata,releaseCatalog,snapshotStarted,catalogGate=null;const cameraGate=new Promise(resolve=>releaseCamera=resolve),metadataGate=new Promise(resolve=>releaseMetadata=resolve);
  const context=await browser.newContext({viewport:{width:1194,height:834},serviceWorkers:'block'});await context.addInitScript(session=>localStorage.setItem('sb-loading-test-auth-token',JSON.stringify(session)),session);
  await context.route('**/*',async r=>{const req=r.request(),url=new URL(req.url()),name=url.pathname.split('/').pop();
   if(url.pathname.endsWith('/js/supabase-settings.js'))return r.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://loading-test.supabase.co',publishableKey:'sb_publishable_loading_fixture_12345'};"});
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('supabase-js')){externalSDK++;return r.abort();}
   if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'text/javascript',body:/chart/i.test(name)?'window.Chart=class{constructor(_n,c){this.data=c.data}update(){}destroy(){}};':''});
   if(name==='zxing-browser-0.2.1.min.js'&&url.hostname==='127.0.0.1'){await cameraGate;return r.continue();}
   if(['17890','17891'].includes(url.port)){if(req.method()==='POST')writes.push('hardware');return r.fulfill({status:503,body:'{}'});}
   if(url.hostname!=='loading-test.supabase.co')return r.continue();
   let data=[];
   if(url.pathname.startsWith('/auth/'))data=name==='user'?user:session;
   else if(url.pathname.includes('/rpc/')){
    if(name==='current_access_context'){accessCalls++;await new Promise(resolve=>setTimeout(resolve,100));data=access;}
    else if(name==='tkn_public_app_settings')data={};
    else if(name==='event_catalog_v1'){if(catalogGate)await catalogGate;data={events:[event],branches:[],cashiers:[],event_only:false,can_manage:true};}
    else if(name==='event_snapshot_v1'){snapshotStarted?.();data=snapshot;}
    else if(name==='cashier_setup_status')data={is_configured:true};
    else if(name==='catalog_products_page_v1')data={items:[product],total:1,page:1,page_size:50,summary:{total:1,active:1,low:0,out:0}};
    else if(name==='get_dashboard_scope_v1')data={summary:{total_products:1},operations:{},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[]};
    else if(name==='tkn_v5262_cashier_box_sale_access')data={can_create:false};
    else writes.push(name);
   }else{if(route==='products-admin.html'&&name==='categories')await metadataGate;if(name==='branches')data=[{id:'40000000-0000-4000-8000-000000000001',code:'BR001',name:'สาขาทดสอบ',is_active:true}];}
   return r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push({route,error:e.message}));
  try{
   await page.goto(base+'/'+route,{waitUntil:'domcontentloaded'});
   if(route.startsWith('event-pos'))await page.waitForFunction(()=>document.getElementById('network').textContent.includes('ออนไลน์'));
   else if(route==='pos.html')await page.locator('#shiftLockScreen:visible').waitFor();
   else if(route==='products-admin.html')await page.locator('#body tr').filter({hasText:product.name}).first().waitFor();
   else{releaseMetadata();await page.waitForFunction(()=>document.getElementById('totalStockQuantity')?.dataset.liveNumberValue!=null);}
   assert.equal(externalSDK,0);assert.equal(accessCalls,1,route+' shares startup authorization');
   releaseMetadata();releaseCamera();assert.equal(await page.evaluate(async()=>window.supabaseClient===(await import('./js/supabase-client.js')).supabaseClient),true);
   if(route.startsWith('event-pos')){
    await page.locator('#eventSelect').selectOption(event.id);await page.locator('#eventArea:visible').waitFor();catalogGate=new Promise(resolve=>releaseCatalog=resolve);const started=new Promise(resolve=>snapshotStarted=resolve);await page.evaluate(()=>{window.__loadingRefresh=window.TKNEventPOS.refresh();});
    await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Snapshot waited for the independent catalog request')),1500))]);releaseCatalog();releaseCatalog=null;await page.evaluate(()=>window.__loadingRefresh);
   }
   results.push({route,startupAccessRequests:accessCalls,externalSDKRequests:externalSDK,singleClient:true});console.log('PASS fast loading '+route);
  }finally{releaseMetadata();releaseCamera();releaseCatalog?.();await context.close();}
 }
 const standalone=await browser.newContext({serviceWorkers:'block'});await standalone.route('**/js/supabase-settings.js*',r=>r.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://loading-test.supabase.co',publishableKey:'sb_publishable_loading_fixture_12345'};"}));await standalone.route('https://loading-test.supabase.co/**',r=>r.abort());
 const fallback=await standalone.newPage();await fallback.goto(base+'/offline.html');const loaded=await fallback.evaluate(async()=>{const [first,second]=await Promise.all([import('./js/supabase-client.js'),import('./js/supabase-client.js')]);return {same:first.supabaseClient===second.supabaseClient&&first.supabaseClient===window.supabaseClient,scripts:[...document.scripts].filter(s=>s.src.includes('/vendor/supabase-2.120.0.js')).length};});assert.equal(loaded.same,true);assert.equal(loaded.scripts,1);await standalone.close();console.log('PASS module-only local SDK fallback and single initialization');
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);fs.mkdirSync('test-results/loading',{recursive:true});fs.writeFileSync('test-results/loading/results.json',JSON.stringify({status:'passed',results,metadataParallel:true,eventReadsParallel:true,cameraDoesNotBlockUI:true,moduleFallback:true,errors,writes},null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './serve.mjs';
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
try {
 browser=await chromium.launch({headless:true});
 const umd=fs.existsSync('test-results/supabase-2.120.0.umd.js')?fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8'):await(await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js')).text();
 const context=await browser.newContext({serviceWorkers:'block'});let configured=false;
 let dashboardFixture=null,holdDashboard=null,notifyDashboardRequest=null,failDashboard=false;
 let recoveryVerifications=0,passwordUpdates=0,pinSaves=0,passwordVerifications=0,failCashierSave=true;
 const user={id:'10000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'onlinetkn.mkt@gmail.com',email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:new Date().toISOString()};
 const branch={id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'โกดังเก็บสินค้า',is_active:true,sort_order:1};
 const {CATEGORIES}=createRequire(import.meta.url)('../js/tkn-category-engine-v5-25-0.js');
 const categories=[{id:'30000000-0000-4000-8000-000000000000',code:'GENERAL',name:'ทั่วไป',parent_id:null,is_active:true},...CATEGORIES.map((name,index)=>({id:`30000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,code:['IT','AUDIO','SHO','JEW','HOM','TOY','FAS','BAG','BEA','GEN'][index],name,parent_id:null,is_active:true}))];
 let bulkEnabled=false,missingSelected=false,failExport=false,exportCalls=0;
 const bulkProducts=Array.from({length:1005},(_,index)=>({id:`40000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,product_code:index===0?'00001234':'CAT-'+String(index).padStart(4,'0'),barcode:index===0?'00001234':'CAT-'+String(index).padStart(4,'0'),name:index===0?'=1+1':index===1004?'UniqueLastItem':'Bulk item '+index,category_id:categories[index>=1000?1:0].id,category_code:index>=1000?'IT':'GENERAL',category_name:categories[index>=1000?1:0].name,unit_name:'ชิ้น',is_active:true,cost_price:0,selling_price:1,minimum_stock:0,total_branch_quantity:1}));
 const permissionSource=fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8');
 const permissions=[...new Set([...permissionSource.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(x=>x[1]).concat(['member.view','member.create','member.apply','member.history','member.all_branches']))];
 const access={user_id:user.id,email:user.email,full_name:'TKN Owner',role:'owner',is_active:true,branch_id:null,landing_page:'./dashboard.html',permissions};
 const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600,iat:Math.floor(Date.now()/1000)})+'.test-signature';
 const emptyDashboard={summary:{total_products:0,total_categories:1,sales_range:0,bills_range:0,returns_range:0},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:`window.TKN_SUPABASE_CONFIG=${JSON.stringify(configured?{url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_browser_test_key_12345'}:{url:'',publishableKey:''})};`});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?`if(!window.supabase){const s=document.createElement('script');s.text=${JSON.stringify(umd)};document.head.append(s);}export const createClient = window.supabase.createClient;`:umd});
  if(url.hostname==='127.0.0.1'&&url.port==='17890')return route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,service:'tkn-hardware-service',version:'1.2.0',token_required:true,printer_ready:true,queued_jobs:0})});
  if(url.hostname==='127.0.0.1'&&url.port==='17891')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,error:'Not running'})});
  if(url.hostname==='inventory-test.supabase.co'){
   let body=null;let status=200;
   if(url.pathname==='/auth/v1/token'){
    const payload=request.postDataJSON();
    if(['browser-test-only','browser-password-2026'].includes(payload.password)){
     if(payload.password==='browser-password-2026')passwordVerifications++;
     body={access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'test-refresh-token',user};
    }
    else {status=400;body={error:'invalid_grant',error_description:'Invalid login credentials',msg:'Invalid login credentials'};}
   }else if(url.pathname==='/auth/v1/verify'){
    recoveryVerifications++;
    body={access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'test-refresh-token',user};
   }else if(url.pathname==='/auth/v1/user'){
    if(request.method()==='PUT')passwordUpdates++;
    body=user;
   }
   else if(url.pathname.includes('/rest/v1/rpc/')){
    const name=url.pathname.split('/').pop();
    if(name==='current_access_context')body=access;
    else if(name==='catalog_products_page_v1'){
     const p=request.postDataJSON(),all=bulkEnabled?bulkProducts:[];let found=all;
     if(p.p_search==='OLD'){found=[bulkProducts[3]];await new Promise(r=>setTimeout(r,250));}
     else if(p.p_search==='NEW')found=[bulkProducts[4]];
     else if(p.p_search)found=found.filter(row=>[row.name,row.product_code,row.barcode].join(' ').toLowerCase().includes(p.p_search.toLowerCase()));
     if(p.p_category_id)found=found.filter(row=>row.category_id===p.p_category_id);
     if(p.p_is_active!==null)found=found.filter(row=>row.is_active===p.p_is_active);
     const start=(p.p_page-1)*p.p_page_size;
     body={items:found.slice(start,start+p.p_page_size),total:found.length,page:p.p_page,page_size:p.p_page_size,summary:{total:all.length,active:all.length,low:0,out:0}};
    }
    else if(name==='export_products_page_v1'){
     exportCalls++;const p=request.postDataJSON();
     if(failExport&&p.p_after_code){status=503;body={message:'Temporary export failure'};}
     else{const all=bulkEnabled?bulkProducts:[],remaining=all.filter(row=>!p.p_after_code||row.product_code>p.p_after_code),items=remaining.slice(0,p.p_limit).map(row=>({...row,product_name:row.name,total_quantity:row.total_branch_quantity}));body={items,total:all.length,snapshot_at:'2026-12-13T00:00:00+00:00',has_more:remaining.length>p.p_limit,next_cursor:items.at(-1)?.product_code||null};}
    }
    else if(name==='get_dashboard_range_v5_13'||name==='get_dashboard_scope_v1'){if(notifyDashboardRequest){notifyDashboardRequest();notifyDashboardRequest=null;}if(holdDashboard)await holdDashboard;if(failDashboard){status=503;body={message:'Temporary dashboard failure'};}else{const fixture=dashboardFixture||emptyDashboard;body={...fixture,scope:{label:'ทุกสาขา (รวมทุกที่)'},summary:{...fixture.summary,total_stock_quantity:0,in_transit_quantity:0}};}}
    else if(name==='admin_access_control_catalog')body={roles:[{id:'owner',code:'owner',name_th:'เจ้าของกิจการ'}],permissions:[],role_permissions:[],branches:[branch]};
    else if(name==='admin_list_users')body=[{user_id:user.id,email:user.email,full_name:'TKN Owner',role_code:'owner',is_active:true}];
    else if(name==='cashier_setup_status')body={is_configured:false};
    else if(name==='admin_set_cashier_profile'){
     pinSaves++;
     if(failCashierSave){failCashierSave=false;status=503;body={message:'Temporary cashier service error'};}else body={};
    }
    else if(name==='get_stock_alert_summary')body={};else body=[];
   }else if(url.pathname.includes('/rest/v1/')){
    const table=url.pathname.split('/').pop();
    body=table==='branches'?[branch]:table==='categories'?categories:table==='units'?[{id:'unit',name:'ชิ้น'}]:[];
    if(table==='product_management_list_v5250'&&bulkEnabled){const ids=url.searchParams.get('id')||'';body=bulkProducts.filter(row=>ids.includes(row.id));if(missingSelected)body=body.slice(0,1);}
   }else body={};
   return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(body)}).catch(()=>{});
  }
  if(url.hostname==='fonts.googleapis.com'||url.hostname==='fonts.gstatic.com')return route.fulfill({contentType:'text/css',body:''});
  return route.continue();
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,ws=>ws.close());
 const page=await context.newPage();const errors=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.dismiss());
 page.on('response',response=>{if(response.url().startsWith(base+'/')&&response.status()>=400)errors.push('Local asset HTTP '+response.status()+': '+new URL(response.url()).pathname)});
 await page.goto(base+'/dashboard.html');
 await page.locator('#loginCard:not(.hidden)').waitFor();
 assert.equal(await page.locator('.tkn-desktop-sidebar').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('tkn-shell-reserved')),false);
 assert.equal(await page.locator('#loginForm button[type=submit]').isDisabled(),true);
 assert.match(await page.locator('#configWarning').textContent(),/ยังไม่ได้เชื่อมต่อ/);
 assert.equal(errors.length,0);console.log('PASS missing configuration shows a stable login message');
 configured=true;await page.reload();await page.locator('#loginForm button[type=submit]:enabled').waitFor();
 await page.locator('#email').fill(user.email);await page.locator('#password').fill('wrong-password');await page.locator('#loginForm button[type=submit]').click();
 await page.waitForFunction(()=>document.querySelector('#loginMessage').textContent.includes('Invalid login credentials'));
 console.log('PASS incorrect password is reported without leaving the login page');
 await page.locator('#password').fill('browser-test-only');await page.locator('#loginForm button[type=submit]').click();
 await page.locator('#appArea:not(.hidden)').waitFor();
 await page.waitForFunction(()=>document.querySelector('#dashboardMessage').textContent.includes('อัปเดตข้อมูลแล้ว'));
 assert.equal(await page.evaluate(()=>window.supabaseClient===window.tknSupabaseClient),true);
 assert.deepEqual(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName)),[]);
 await page.evaluate(()=>window.TKNAuthGuard.beginNavigation());assert.equal(await page.locator('main').evaluate(node=>getComputedStyle(node).visibility),'visible');assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::after').content),'none');await page.evaluate(()=>window.TKNAuthGuard.ready());
 console.log('PASS static UI: no running CSS animations, no spinner and no blank departure screen');
 console.log('PASS email login, shared client, authenticated dashboard, and empty data');
 dashboardFixture={...emptyDashboard,summary:{...emptyDashboard.summary,sales_range:100},recent_inventory:[{branch_code:'BR001',product_code:'STEADY-A',product_name:'สินค้าทดสอบเรียลไทม์',quantity:5,stock_status:'IN_STOCK'}],category_sales:[{category_name:'ทั่วไป',total_sales:100,percent:100}],daily_sales:[{sale_date:'2026-12-17',total_sales:100}]};
 await page.evaluate(()=>window.TKNDashboardRange.reload({quiet:true}));await page.locator('#recentProducts tr[data-live-key]').waitFor();
 await page.locator('#dashboardRangePreset').selectOption('CUSTOM');const appliedDate=await page.locator('#dashboardStartDate').inputValue();await page.evaluate(()=>{window.__steadyRow=document.querySelector('#recentProducts tr');window.__steadyCharts=['salesChart','categorySalesChart','salesTrendChart'].map(id=>window.Chart?.getChart?.(id));document.getElementById('dashboardStartDate').value='2030-01-01';document.getElementById('dashboardStartDate').focus();});
 let releaseDashboard,requestArrived;holdDashboard=new Promise(resolve=>releaseDashboard=resolve);const arrived=new Promise(resolve=>requestArrived=resolve);notifyDashboardRequest=requestArrived;
 await page.evaluate(()=>{window.__quietRead=window.TKNDashboardRange.reload({quiet:true});});await arrived;
 assert.match(await page.locator('#salesToday').textContent(),/100/);assert.ok(!(await page.locator('#dashboardMessage').textContent()).includes('กำลังโหลด'));assert.equal(await page.locator('#refreshBtn').isEnabled(),true);
 dashboardFixture={...dashboardFixture,summary:{...dashboardFixture.summary,sales_range:125},recent_inventory:[{...dashboardFixture.recent_inventory[0],quantity:7}],category_sales:[{category_name:'ทั่วไป',total_sales:125,percent:100}]};releaseDashboard();holdDashboard=null;await page.evaluate(()=>window.__quietRead);
 assert.match(await page.locator('#salesToday').textContent(),/125/);assert.equal(await page.locator('#recentProducts td').nth(4).textContent(),'7');assert.equal(await page.locator('#dashboardStartDate').inputValue(),'2030-01-01');
 assert.equal(await page.evaluate(()=>document.activeElement===document.getElementById('dashboardStartDate')&&document.querySelector('#recentProducts tr')===window.__steadyRow),true);
 assert.equal(await page.evaluate(()=>['salesChart','categorySalesChart','salesTrendChart'].every((id,i)=>!window.__steadyCharts[i]||window.Chart.getChart(id)===window.__steadyCharts[i])),true);
 const steadyMutations=await page.evaluate(async()=>{let count=0;const observer=new MutationObserver(records=>count+=records.length);observer.observe(document.getElementById('recentProducts'),{childList:true,subtree:true,characterData:true});await window.TKNDashboardRange.reload({quiet:true});count+=observer.takeRecords().length;observer.disconnect();return count;});assert.equal(steadyMutations,0);
 failDashboard=true;await page.evaluate(()=>window.TKNDashboardRange.reload({quiet:true}));assert.match(await page.locator('#salesToday').textContent(),/125/);assert.equal(await page.locator('#recentProducts tr[data-live-key]').count(),1);failDashboard=false;await page.evaluate(()=>window.TKNDashboardRange.reload({quiet:true}));await page.locator('#dashboardStartDate').fill(appliedDate);
 console.log('PASS live Dashboard keeps rows and charts, applies new totals without loading flashes, preserves unapplied date edits and retains last data on a failed background read');
 await page.evaluate(()=>document.fonts.load('400 16px Sarabun','ภาษาไทย'));
 assert.equal(await page.evaluate(()=>document.fonts.check('400 16px Sarabun','ภาษาไทย')),true);
 await page.locator('.tkn-shell-brand').waitFor();
 assert.equal(await page.locator('.tkn-shell-brand').textContent().then(x=>x.trim()),'');
 assert.equal(await page.locator('.tkn-shell-brand img').count(),1);
 const pages=['products-admin.html','receive.html','issue.html','transfer-create.html','transfer-history.html','stock-count.html','stock-count-history.html','reports.html','users-admin.html','categories-admin.html','members.html','purchase-order-create.html','purchase-order-history.html','transactions.html','stock-alerts.html','mobile-stock-check.html','box-qr-stock.html','sort-pack-qr.html','print-labels.html','pos.html','sales-return.html','sales-return-history.html','import-export.html','manual-product-import.html','stock-intake.html','stock-putaway.html','box-inspection.html','storage-locations.html','system-settings.html','universal-import.html','pos-box-sale.html'];
 for(const name of process.argv.includes('--settings-only')?[]:pages){
  await page.goto(base+'/'+name);await page.waitForTimeout(450);
  if(errors.length)throw new Error(name+': '+errors.join(' | '));
  assert.match(await page.evaluate(()=>getComputedStyle(document.body).fontFamily),/Sarabun/);
  if(name==='categories-admin.html'){
   assert.equal(await page.locator('#categoryList .master-data-item').count(),categories.length);
   await page.screenshot({path:'test-results/typography-desktop-categories.png',fullPage:true});
  }
  assert.deepEqual(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName)),[],name+' must have no motion');console.log('PASS browser page '+name);
 }
 await page.setViewportSize({width:390,height:844});
 for(const name of process.argv.includes('--settings-only')?[]:['dashboard.html','categories-admin.html','pos.html','print-labels.html']){
  await page.goto(base+'/'+name);await page.waitForTimeout(500);
  await page.locator('.tkn-mobile-topbar').waitFor();
  assert.equal(await page.locator('.tkn-mobile-brand').textContent().then(x=>x.trim()),'');
  assert.equal(await page.locator('.tkn-mobile-brand img').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'test-results/typography-mobile-'+name.replace('.html','.png'),fullPage:true});
 }
 await page.setViewportSize({width:1280,height:720});
 assert.equal(errors.length,0);console.log('PASS bundled Sarabun fonts, logo-only headers, complete categories and mobile layouts');
 // Exercise large catalogs and failure cases through the actual UI and Supabase SDK.
 bulkEnabled=true;await page.goto(base+'/products-admin.html');
 await page.waitForFunction(()=>document.querySelector('#totalProducts').textContent==='1,005');
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.setViewportSize({width:1280,height:720});
 assert.equal(await page.locator('#body tr').count(),50);
 await page.locator('#catalogNext').click();await page.waitForFunction(()=>document.querySelector('#catalogPageInfo').textContent.startsWith('หน้า 2 '));
 assert.equal(await page.locator('#body tr').count(),50);
 await page.locator('#categoryFilter').selectOption(categories[1].id);await page.waitForFunction(()=>document.querySelector('#body').children.length===5);
 assert.equal(await page.locator('#resultCount').textContent(),'5 รายการ');assert.equal(await page.locator('#totalProducts').textContent(),'1,005');
 await page.locator('#categoryFilter').selectOption('');await page.waitForFunction(()=>document.querySelector('#body').children.length===50);
 await page.locator('#body input.code-select').first().check();
 await page.locator('#search').fill('UniqueLastItem');await page.locator('#searchBtn').click();await page.waitForFunction(()=>document.querySelector('#body').children.length===1);
 await page.locator('#body input.code-select').first().check();
 await page.evaluate(()=>{window.auditZips=[];window.TKNCodeDownload={...window.TKNCodeDownload,downloadProductZip:async items=>window.auditZips.push(items.map(row=>row.id))}});
 await page.locator('#downloadSelectedProductCodes').click();await page.waitForFunction(()=>window.auditZips.length===1);
 assert.deepEqual(await page.evaluate(()=>window.auditZips[0]),[bulkProducts[0].id,bulkProducts[1004].id]);
 missingSelected=true;await page.locator('#downloadSelectedProductCodes').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('บางรายการถูกลบ'));
 assert.equal(await page.evaluate(()=>window.auditZips.length),1);missingSelected=false;
 const older=page.waitForRequest(request=>request.url().includes('/rpc/catalog_products_page_v1')&&request.postDataJSON()?.p_search==='OLD');
 await page.locator('#search').fill('OLD');await page.locator('#searchBtn').click();await older;
 await page.locator('#search').fill('NEW');await page.locator('#searchBtn').click();await page.waitForFunction(()=>document.querySelector('#body .code-text')?.textContent==='CAT-0004');
 await page.waitForTimeout(350);assert.equal(await page.locator('#body .code-text').textContent(),'CAT-0004');
 console.log('PASS 1005-product pagination, global counts, filters, complete cross-search ZIPs, missing-item rejection and latest-search wins');
 await page.goto(base+'/import-export.html');await page.locator('#exportBtn:enabled').waitFor();
 let downloads=0;page.on('download',()=>downloads++);const exported=page.waitForEvent('download');await page.locator('#exportBtn').click();
 const download=await exported;await download.saveAs('test-results/stability-export.csv');
 const contents=fs.readFileSync('test-results/stability-export.csv','utf8');assert.equal(contents.trimEnd().split('\r\n').length,1006);
 assert.ok(contents.includes('"\t=1+1"'));assert.ok(contents.includes('"\t00001234"'));assert.equal(exportCalls,3);
 await page.locator('#fileInput').setInputFiles('test-results/stability-export.csv');await page.waitForFunction(()=>rawRows.length===1005);
 assert.equal(await page.evaluate(()=>rawRows[0].product_code),'00001234');assert.equal(await page.evaluate(()=>rawRows[0].product_name),'=1+1');
 failExport=true;await page.locator('#exportBtn').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('Export ไม่สำเร็จ'));
 assert.equal(downloads,1);assert.equal(await page.locator('#exportBtn').isEnabled(),true);failExport=false;bulkEnabled=false;
 assert.equal(errors.length,0);console.log('PASS complete 1005-row export, CSV formula/identifier protection, CSV reimport and no partial download after failure');
 const pairingToken='a'.repeat(64);await page.goto(base+'/hardware-settings.html#hardware_token='+pairingToken);
 await page.waitForFunction(()=>window.TKNHardware?.getSessionToken().length===64);
 assert.equal(await page.evaluate(()=>location.hash),'');assert.equal(await page.evaluate(()=>TKNHardware.getSessionToken()),pairingToken);
 const pairedTab=await context.newPage();await pairedTab.goto(base+'/hardware-settings.html');await pairedTab.waitForFunction(()=>window.TKNHardware?.getSessionToken().length===64);
 assert.equal(await pairedTab.evaluate(()=>TKNHardware.getSessionToken()),pairingToken);await pairedTab.close();
 console.log('PASS private pairing fragment is removed and device pairing survives across tabs');
 const testPrintRequests=[];
 await page.route('http://127.0.0.1:1789*/**',async route=>{
  const request=route.request(),url=new URL(request.url());
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'Content-Type,X-TKN-Hardware-Token'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  let status=200,body={ok:true};
  if(url.pathname==='/health')body={ok:true,service:url.port==='17890'?'tkn-hardware-service':'tkn-rongta-bridge',token_required:true,printer_ready:true};
  else if(url.pathname==='/print/raw'){testPrintRequests.push(request.postDataJSON());}
  else if(url.pathname==='/printers')body={ok:true,printers:['RONGTA 80mm Series Printer']};
  else{status=404;body={ok:false,error:'Unknown hardware route'};}
  return route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(body)});
 });
 await page.locator('#testPrint').click();
 await page.waitForFunction(()=>document.body.textContent.includes('ส่งงานทดสอบ Driver สำเร็จ'));
 assert.equal(testPrintRequests.length,1);assert.ok(Buffer.from(testPrintRequests[0].data_base64,'base64').toString('ascii').includes('TKN PRINTER TEST'));
 await page.unroute('http://127.0.0.1:1789*/**');
 console.log('PASS actual test-print button sends a supported RAW command without contacting a physical printer');
 // Exercise actual shared controls across authenticated pages and a second tab.
 await page.goto(base+'/print-labels.html');
 const panel=page.locator('[data-tkn-appearance]');
 await page.locator('details').filter({has:panel}).locator('summary').click();
 await panel.locator('[data-appearance="sizeMode"]').selectOption('manual');
 await panel.locator('[data-appearance="qrMm"]').fill('10');await panel.locator('[data-appearance="qrMm"]').dispatchEvent('change');
 await panel.locator('[data-appearance="barcodeMm"]').fill('4');await panel.locator('[data-appearance="barcodeMm"]').dispatchEvent('change');
 await panel.locator('[data-appearance="fontPx"]').fill('9');await panel.locator('[data-appearance="fontPx"]').dispatchEvent('change');
 for(const [name,host] of [['print-labels.html','#printSheet'],['sort-pack-qr.html','#labelPreview'],['box-qr-stock.html','#finalBoxQr']]){
  console.log('Checking shared label settings: '+name);
  await page.goto(base+'/'+name);await page.waitForFunction(selector=>document.querySelector(selector)?.style.getPropertyValue('--tkn-label-qr')==='10mm',host);
  const actual=await page.locator(host).evaluate(node=>[node.style.getPropertyValue('--tkn-label-barcode'),node.style.getPropertyValue('--tkn-label-name-font')]);
  assert.deepEqual(actual,['4mm','9px']);assert.equal(await page.locator('[data-appearance="qrMm"]').inputValue(),'10');
 }
 const second=await context.newPage();await second.goto(base+'/print-labels.html');
 await second.locator('details').filter({has:second.locator('[data-tkn-appearance]')}).locator('summary').click();
 await second.locator('[data-appearance="barcodeMm"]').fill('7');await second.locator('[data-appearance="barcodeMm"]').dispatchEvent('change');
 await page.waitForFunction(()=>document.querySelector('#finalBoxQr').style.getPropertyValue('--tkn-label-barcode')==='7mm');
 await second.locator('#paperPreset').selectOption('custom');
 await second.locator('#customWidth').fill('63');await second.locator('#customWidth').dispatchEvent('change');
 await second.locator('#customHeight').fill('42');await second.locator('#customHeight').dispatchEvent('change');
 await second.goto(base+'/sort-pack-qr.html');await second.waitForFunction(()=>document.querySelector('#labelCustomWidth')?.value==='63');
 assert.equal(await second.locator('#labelSizePreset').inputValue(),'CUSTOM');
 assert.equal(await second.locator('#labelCustomWidth').inputValue(),'63');
 const partial=await second.evaluate(()=>{TKNPrintPlatform.saveProductSettings({dpi:600});return TKNPrintPlatform.getProductSettings()});
 assert.equal(partial.customWidth,63);assert.equal(partial.customHeight,42);assert.equal(partial.gap,2);assert.equal(partial.width,undefined);
 await second.goto(base+'/print-labels.html');await second.locator('details').filter({has:second.locator('[data-tkn-appearance]')}).locator('summary').click();
 await second.locator('[data-appearance-reset]').click();
 await page.waitForFunction(()=>document.querySelector('[data-appearance="sizeMode"]').value==='auto');
 await second.close();assert.equal(errors.length,0);
 console.log('PASS adjustable QR/barcode/font controls, cross-page and cross-tab synchronization, custom paper migration, partial settings preservation and reset');
 await page.goto(base+'/set-password.html?onboarding=1#recovery_token=0123456789abcdef0123456789abcdef0123456789abcdef01234567');
 await page.locator('#recoveryPrompt:visible').waitFor();
 assert.equal(await page.locator('#passwordForm').isVisible(),false);
 assert.equal(recoveryVerifications,0);
 await page.locator('#verifyRecovery').click();
 await page.locator('#passwordForm:visible').waitFor();
 assert.equal(recoveryVerifications,1);
 assert.equal(await page.evaluate(()=>location.hash),'');
 assert.equal(await page.locator('#cashierSetup').isVisible(),false);
 await page.locator('#newPassword').fill('browser-password-2026');
 await page.locator('#confirmPassword').fill('different-password-2026');
 await page.locator('#savePassword').click();
 await page.waitForFunction(()=>document.querySelector('#passwordMessage').textContent.includes('ยืนยันให้ตรงกัน'));
 assert.equal(passwordUpdates,0);
 await page.locator('#confirmPassword').fill('browser-password-2026');
 await page.locator('#savePassword').click();
 await page.locator('#continueLink:visible').waitFor();
 assert.match(await page.locator('#passwordMessage').textContent(),/ทดสอบเข้าสู่ระบบด้วยอีเมลสำเร็จ/);
 assert.equal(passwordUpdates,1);assert.equal(passwordVerifications,1);assert.equal(pinSaves,0);
 await page.locator('#cashierSetup:visible').waitFor();
 await page.locator('#cashierPin').fill('482759');
 await page.locator('#saveCashier').click();
 await page.waitForFunction(()=>document.querySelector('#cashierMessage').textContent.includes('คุณยังเข้าใช้งานด้วยรหัสผ่าน'));
 assert.equal(await page.locator('#continueLink').isVisible(),true);
 assert.equal(passwordUpdates,1);
 await page.locator('#saveCashier').click();
 await page.waitForFunction(()=>document.querySelector('#cashierMessage').textContent.includes('บันทึก PIN ผู้ขายแล้ว'));
 assert.equal(await page.locator('#cashierPin').inputValue(),'');
 assert.equal(errors.length,0);
 console.log('PASS password saves and verifies email login before optional PIN setup; PIN failure preserves password access');
 if(process.argv.includes('--full-audit')){const {runFullPageAudit}=await import('./test-full-page-audit.mjs');await runFullPageAudit({context,page,base,user,access,branch,categories});}
 await page.goto(base+'/dashboard.html');await page.locator('#appArea:not(.hidden)').waitFor();
 await page.locator('.tkn-logout-btn:visible').first().click();await page.locator('#loginCard:not(.hidden)').waitFor();
 assert.equal(errors.length,0);console.log('PASS logout');
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/browser.json',JSON.stringify({status:'passed',pages:pages.length+3,catalogRecordsTested:1005,largeExportsAndFailures:true,devicePairingAcrossTabs:true,environment:'Chromium with mocked Supabase HTTP responses; physical hardware not tested'},null,2));
 await context.close();
}catch(error){console.error(error);process.exitCode=1;}
finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}

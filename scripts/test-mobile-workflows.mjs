import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {createServer} from './serve.mjs';
fs.mkdirSync('test-results',{recursive:true});
const sdkPath='test-results/supabase-2.120.0.umd.js';
if(!fs.existsSync(sdkPath)){const response=await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js',{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('Supabase test SDK HTTP '+response.status);fs.writeFileSync(sdkPath,await response.text());}
const umd=fs.readFileSync(sdkPath,'utf8');
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const engine=process.argv.includes('--webkit')?'webkit':'chromium';
const base=`http://127.0.0.1:${server.address().port}`,browser=await ({chromium,webkit})[engine].launch({headless:true});
const user={id:'10000000-0000-4000-8000-000000000001',email:'mobile-test@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:new Date().toISOString()};
const branch={id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'หน้าร้านชลบุรี',is_active:true};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const products=Array.from({length:1005},(_,index)=>({id:`40000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,product_code:index===0?'00001234':index===1?'SPK-0002':'SKU-'+String(index+1).padStart(4,'0'),barcode:index===0?'8850000000123':'SKU-'+String(index+1).padStart(4,'0'),name:index===0?'ไมโครโฟนไร้สาย TKN รุ่นพกพา':index===1?'ลำโพงบลูทูธ':'สินค้าทดสอบ '+String(index+1).padStart(4,'0'),category_name:'ไอที',category_id:'30000000-0000-4000-8000-000000000001',product_type_th:'อุปกรณ์',brand_name:'TKN',model_name:'Mobile',is_active:true,cost_price:30,selling_price:100,total_branch_quantity:index===1?0:12,quantity:index===1?0:12}));
const sales=[],requests=[],errors=[];let promotions=[],failLoading=false;
const shift={shift_id:'50000000-0000-4000-8000-000000000001',employee_code:'MOBILE',display_name:'พนักงานทดสอบ',branch_id:branch.id,opened_at:new Date().toISOString()};
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.test-signature';
const session={access_token:token,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
let hardwarePosts=0;
function matchesIds(url,row){const id=url.searchParams.get('id')||url.searchParams.get('product_id');if(!id)return true;return id.includes(row.id)||id.includes(row.product_id||'--');}
async function contextFor({width=390,height=844,touch=width<1025,role='owner',savedShift=false,counterOnly=false}={}){
 const access={user_id:user.id,email:user.email,full_name:'ผู้ทดสอบมือถือ',role,is_active:true,branch_id:branch.id,landing_page:'./dashboard.html',permissions:counterOnly?['pos.use','pos.search_bill']:role==='owner'?permissions:permissions.filter(permission=>!permission.startsWith('product.')&&!permission.startsWith('user.'))};
 const context=await browser.newContext({viewport:{width,height},isMobile:width<1025&&touch,hasTouch:touch,deviceScaleFactor:1,timezoneId:'Asia/Bangkok',locale:'th-TH',serviceWorkers:'block'});
 await context.addInitScript(({session,shift,savedShift})=>{localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session));localStorage.setItem('tkn_hardware_settings_v1',JSON.stringify({mode:'BROWSER',auto_drawer_cash:false}));if(savedShift)sessionStorage.setItem('tkn_cashier_shift',JSON.stringify(shift));},{session,shift,savedShift});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_mobile_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?`if(!window.supabase){const s=document.createElement('script');s.text=${JSON.stringify(umd)};document.head.append(s);}export const createClient=window.supabase.createClient;`:umd});
  if(/zxing/i.test(url.href))return route.fulfill({contentType:'text/javascript',body:'window.ZXingBrowser=window.ZXingBrowser||{};'});
  if(['127.0.0.1','localhost'].includes(url.hostname)&&['17890','17891'].includes(url.port)){if(request.method()==='POST')hardwarePosts++;return route.fulfill({contentType:'application/json',body:JSON.stringify({ok:false,error:'Test hardware disabled'})});}
  if(url.hostname!=='inventory-test.supabase.co')return route.continue();
  let data={},status=200;
  const resource=url.pathname.split('/').pop();
  if(url.pathname.startsWith('/auth/'))data=resource==='user'?user:session;
  else if(url.pathname.includes('/rpc/')){
   const payload=request.postDataJSON()||{};requests.push({resource,payload});
   if(resource==='current_access_context')data=access;
   else if(resource==='event_catalog_v1')data={events:[],branches:[branch],cashiers:[],can_manage:false,event_only:false};
   else if(resource==='get_inventory_scope_v1'){
    const product=products.find(product=>product.id===payload.p_product_id)||products[0],quantity=product.quantity;
    data={scope:{branch_id:payload.p_branch_id||null,label:payload.p_branch_id?branch.name:'ทุกสาขา (รวมทุกที่)'},summary:{total_stock_quantity:quantity,on_hand_quantity:quantity,in_transit_quantity:0,in_box_quantity:0,outside_box_quantity:quantity},items:[{...product,product_name:product.name,total_quantity:quantity}],positions:[{branch_id:branch.id,branch_name:branch.name,on_hand_quantity:quantity,total_quantity:quantity,in_box_quantity:0,outside_box_quantity:quantity,in_transit_quantity:0}],boxes:[]};
   }
   else if(resource==='cashier_setup_status')data={is_configured:true};
   else if(resource==='open_cashier_shift')data=shift;
   else if(resource==='tkn_v5262_cashier_box_sale_access')data={can_create:false};
   else if(resource==='find_product_by_barcode')data=products.filter(product=>[product.product_code,product.barcode].includes(payload.p_barcode));
   else if(resource==='upsert_product_promotion_v5250'){
    for(const id of payload.p_product_ids){const product=products.find(item=>item.id===id);promotions.push({id:`60000000-0000-4000-8000-${String(promotions.length+1).padStart(12,'0')}`,product_id:id,promo_name:payload.p_promo_name,normal_price:product.selling_price,promo_price:payload.p_promo_price??product.selling_price*(1-payload.p_discount_percent/100),start_at:payload.p_start_at,end_at:payload.p_end_at});}data=payload.p_product_ids.length;
   }else if(resource==='deactivate_product_promotion_v5250'){promotions=promotions.filter(promo=>promo.id!==payload.p_promotion_id);data=true;}
   else if(resource==='create_pos_sale_safety_v3_5'){
    await new Promise(resolve=>setTimeout(resolve,150));sales.push(payload);const total=payload.p_items.reduce((sum,item)=>sum+item.quantity*item.unit_price-item.discount_amount,0)-payload.p_discount_amount;
    for(const item of payload.p_items){const product=products.find(product=>product.id===item.product_id);product.quantity-=item.quantity;product.total_branch_quantity-=item.quantity;}
    data={id:'70000000-0000-4000-8000-000000000001',sale_no:'MOBILE-TEST-001',change_amount:payload.p_received_amount-total};
   }else if(resource==='get_dashboard_range_v5_13')data={summary:{total_products:1005,total_categories:1,sales_range:0,bills_range:0,returns_range:0},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};
   else if(resource==='tkn_v5315_list_branch_box_catalog')data=[];
   else data={};
  }else{
   const offset=Number(url.searchParams.get('offset')||request.headers().range?.split('-')[0]||0),limit=Number(url.searchParams.get('limit')||5000);
   if(resource==='branches')data=[branch];
   else if(resource==='categories')data=[{id:products[0].category_id,name:'ไอที',is_active:true}];
   else if(resource==='product_management_list_v5250'){
    if(failLoading&&offset>=500){status=503;data={message:'Simulated product page failure'};}
    else data=products.filter(product=>matchesIds(url,product)).slice(offset,offset+limit);
   }else if(resource==='active_product_promotions_v5250')data=promotions.filter(promo=>matchesIds(url,{id:promo.product_id})).slice(offset,offset+limit);
   else if(resource==='products')data=products.filter(product=>matchesIds(url,product));
   else if(resource==='branch_inventory_list')data=products.filter(product=>matchesIds(url,product)&&product.quantity>0).slice(0,20).map(product=>({product_id:product.id,product_code:product.product_code,product_name:product.name,quantity:product.quantity,selling_price:product.selling_price,branch_id:branch.id,branch_name:branch.name}));
   else if(resource==='tkn_v5261_product_stock_position')data=products.filter(product=>matchesIds(url,product)).map(product=>({product_id:product.id,branch_id:branch.id,branch_name:branch.name,stock_remaining:product.quantity,in_box:0,outside_box_available:product.quantity,sold_quantity:0}));
   else if(resource==='product_list')data=[products[0]];
   else data=[];
  }
  return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());
 return context;
}
function track(page){page.on('pageerror',error=>{errors.push(error.message);console.log('BROWSER ERROR '+error.stack);});page.on('dialog',dialog=>dialog.accept());}
async function ready(page,route){await page.goto(base+'/'+route);try{await page.locator('.tkn-mobile-dock').waitFor({state:'attached'});await page.waitForFunction(()=>document.body.classList.contains('tkn-shell-ready'));}catch(error){await page.screenshot({path:'test-results/mobile-failure.png'});console.log(JSON.stringify({url:page.url(),body:(await page.locator('body').textContent()).slice(0,1200),calls:requests.slice(-15)}));throw error;}}
async function fit(page){const metrics=await page.evaluate(()=>({width:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));if(metrics.scroll>metrics.client+1){await page.screenshot({path:'test-results/mobile-overflow.png'});console.log(JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].map(node=>({node:node.tagName,id:node.id,cls:String(node.className).slice(0,70),right:node.getBoundingClientRect().right,width:node.getBoundingClientRect().width})).filter(row=>row.right>document.documentElement.clientWidth+1&&row.width>0).slice(0,15))));}assert.ok(metrics.scroll<=metrics.client+1,JSON.stringify(metrics));}
async function touchMatrix(){
 const results=[];fs.mkdirSync('test-results/pos-touch',{recursive:true});
 const reachable=async locator=>{await locator.scrollIntoViewIfNeeded();return locator.evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.x>=0&&r.right<=innerWidth+1&&r.y>=0&&r.bottom<=innerHeight+1&&(hit===node||node.contains(hit));});};
 for(const [width,height] of [[360,800],[390,844],[768,1024],[820,1180],[1024,768],[1180,820],[1194,834],[1366,1024],[1376,1032],[1440,960]]){
  for(const product of products){product.quantity=12;product.total_branch_quantity=12;}promotions=[];
  const context=await contextFor({width,height,touch:true}),page=await context.newPage();track(page);
  try{
   await ready(page,'pos.html');await page.locator('#shiftLockScreen:visible').waitFor();assert.equal(await page.locator('body').evaluate(node=>node.classList.contains('pos-touch-workspace')),true);
   await page.locator('#shiftLockEmployeeCode').fill('MOBILE');await page.locator('#shiftLockPin').fill('123456');assert.equal(await reachable(page.locator('#shiftLockSubmit')),true,'Shift action fits '+width);await page.locator('#shiftLockSubmit').tap();await page.locator('#shiftLockScreen').waitFor({state:'hidden'});
   assert.notEqual(await page.evaluate(()=>document.activeElement.id),'search','Touch startup must not force the search keyboard');
   await page.locator('#search').fill('00001234');await page.locator('#searchButton').tap();await page.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);await fit(page);
   if(width<768)await page.locator('#mobilePosAction').tap();
   else{const search=await page.locator('.search-card').boundingBox(),cart=await page.locator('.cart-card').boundingBox();assert.ok(search.x+search.width<=cart.x+1,'Tablet shows products beside cart '+width);await page.waitForFunction(()=>document.getElementById('mobilePosAction').textContent==='ชำระเงิน');}
   await page.locator('.tkn-qty-stepper button[aria-label="เพิ่มจำนวน"]').tap();await page.waitForFunction(()=>document.querySelector('.tkn-qty-stepper input').value==='2');assert.match(await page.locator('#netTotal').textContent(),/200/);
   const cartBox=await page.locator('.cart-item').evaluate(row=>({info:row.querySelector('.cart-info').getBoundingClientRect().bottom,controls:row.querySelector('.cart-controls').getBoundingClientRect().top}));assert.ok(cartBox.info<=cartBox.controls+1,'Cart details clear controls '+width);
   for(const button of await page.locator('.cart-controls>.btn').all()){assert.equal(await reachable(button),true,'Cart action reachable '+width);assert.ok(await button.evaluate(node=>node.getBoundingClientRect().bottom<=node.closest('.cart-item').getBoundingClientRect().bottom+1),'Cart action stays inside its row '+width);}
   await page.screenshot({path:'test-results/pos-touch/'+engine+'-'+width+'x'+height+'-cart.png'});
   if(width===1180){await page.setViewportSize({width:820,height:1180});await page.waitForFunction(()=>document.getElementById('mobilePosAction').textContent==='ชำระเงิน');assert.equal(await page.locator('.tkn-qty-stepper input').inputValue(),'2');await page.setViewportSize({width,height});await fit(page);}
   await page.locator('#mobilePosAction').tap();await page.locator('#paymentDialog:visible').waitFor();await page.locator('#paymentDialogReceived').fill('100');assert.equal(await page.locator('#confirmPayment').isDisabled(),true);await page.locator('#paymentDialogReceived').fill('250');assert.match(await page.locator('#paymentDialogChange').textContent(),/50/);
   if([390,1194].includes(width)){await page.setViewportSize({width,height:420});await page.waitForFunction(()=>document.body.classList.contains('tkn-keyboard-open'));assert.equal(await page.locator('#mobilePosBar').isVisible(),false);assert.equal(await reachable(page.locator('#paymentDialogReceived')),true,'Cash input clears keyboard');assert.equal(await reachable(page.locator('#confirmPayment')),true,'Payment action clears keyboard');}
   const popup=await page.locator('#paymentDialog').boundingBox();assert.ok(popup.x>=0&&popup.x+popup.width<=width+1&&popup.y>=0&&popup.y+popup.height<=([390,1194].includes(width)?421:height+1),'Payment fits visible viewport '+width);
   await page.locator('#cancelPayment').tap();await page.setViewportSize({width,height});await page.locator('#search').evaluate(node=>node.blur());assert.equal(await page.locator('.tkn-qty-stepper input').inputValue(),'2');await page.waitForFunction(()=>!document.body.classList.contains('tkn-keyboard-open'));
   await page.locator('#mobilePosAction').tap();await page.locator('#paymentDialog:visible').waitFor();await page.locator('#paymentDialogReceived').fill('250');await page.locator('#payment').selectOption('TRANSFER');const before=sales.length;await page.locator('#paymentForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await page.locator('#paymentSuccessDialog:visible').waitFor();assert.equal(sales.length,before+1,'One payment after a double submission');assert.equal(sales.at(-1).p_items[0].quantity,2);assert.equal(sales.at(-1).p_branch_id,branch.id);
   await page.screenshot({path:'test-results/pos-touch/'+engine+'-'+width+'x'+height+'.png'});results.push({width,height,tablet:width>=768,keyboard:[390,1194].includes(width),sale:true});console.log('PASS '+engine+' touch POS '+width+'x'+height);
  }finally{await context.close();}
 }
 const desktop=await contextFor({width:1440,touch:false,savedShift:true}),page=await desktop.newPage();track(page);await ready(page,'pos.html');assert.equal(await page.locator('#mobilePosBar').isVisible(),false);assert.equal(await page.locator('body').evaluate(node=>node.classList.contains('pos-touch-workspace')),false);await desktop.close();
 assert.deepEqual(errors,[]);assert.equal(hardwarePosts,0);fs.writeFileSync('test-results/pos-touch/'+engine+'.json',JSON.stringify({status:'passed',engine,results,desktopPreserved:true,physicalHardwareCommands:hardwarePosts,errors},null,2));
}
try{
 if(process.argv.includes('--touch-matrix'))await touchMatrix();
 else{
 fs.mkdirSync('test-results',{recursive:true});
 const context=await contextFor(),page=await context.newPage();track(page);
 await ready(page,'pos.html');await page.locator('#shiftLockScreen:not([hidden])').waitFor();
 await page.waitForFunction(()=>document.querySelector('#shiftLockForm [data-pos-mode=event]')?.getAttribute('href')?.includes('event-pos.html'));
 assert.equal(await page.locator('.tkn-desktop-sidebar [data-route-key=eventPos],.tkn-app-launcher [data-route-key=eventPos]').count(),0);
 await page.locator('#shiftLockEmployeeCode').fill('MOBILE');await page.locator('#shiftLockPin').fill('123456');await page.locator('#shiftLockSubmit').click();await page.locator('#shiftLockScreen').waitFor({state:'hidden'});
 assert.equal(await page.locator('.tkn-mobile-dock [data-route-key=promotions]').count(),1);
 await page.locator('.tkn-mobile-dock [data-route-key=promotions]').click();await page.waitForURL('**/stock-promotions.html');await page.waitForFunction(()=>document.querySelector('#resultSummary')?.textContent.includes('1,005'));
 assert.equal(await page.locator('#productBody tr').count(),50);await fit(page);
 await page.locator('#promoLoadMore').click();assert.equal(await page.locator('#productBody tr').count(),100);
 await page.locator('#search').fill('00001234');await page.locator('#productBody input').check();
 await page.locator('#search').fill('SKU-1005');await page.locator('#productBody input').check();
 assert.equal(await page.locator('#selectedCount').textContent(),'2');
 await page.screenshot({path:'test-results/mobile-promotions-picker.png'});
 await page.locator('#mobilePromoAction').click();await page.locator('#promoName').fill('โปรมือถือ 10%');
 await page.screenshot({path:'test-results/mobile-promotions-editor.png'});
 await page.locator('#mobilePromoAction').click();await page.waitForFunction(()=>document.querySelector('#message')?.textContent.includes('สร้างโปรโมชั่นสำเร็จ'));
 assert.equal(promotions.length,2);assert.equal(promotions[0].promo_price,90);
 await page.locator('[data-promo-view=active]').click();await page.locator('#activePromos .active-item').first().waitFor();await fit(page);
 await page.screenshot({path:'test-results/mobile-promotions-active.png'});
 await page.locator('.tkn-mobile-dock [data-route-key=pos]').click();await page.waitForURL('**/pos.html');await page.waitForFunction(()=>document.querySelector('#search')?.disabled===false);
 await page.locator('#search').fill('00001234');await page.locator('#searchButton').click();await page.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);
 assert.match(await page.locator('#netTotal').textContent(),/90/);
 assert.ok(await page.locator('.product-result>div').first().evaluate(node=>node.getBoundingClientRect().width>180),'Product names must have usable width');
 await page.screenshot({path:'test-results/mobile-pos-products.png'});
 await page.locator('body>.tkn-pos-modes [data-pos-mode=event]').click();await page.waitForURL('**/event-pos.html?choose=1');
 await page.waitForFunction(()=>document.querySelector('.tkn-pos-modes [data-pos-mode=store]')?.getAttribute('href')==='./pos.html');
 assert.equal(await page.locator('.tkn-pos-modes [data-pos-mode=event]').getAttribute('aria-current'),'page');await fit(page);
 await page.locator('.tkn-pos-modes [data-pos-mode=store]').click();await page.waitForURL('**/pos.html');await page.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);
 assert.match(await page.locator('#netTotal').textContent(),/90/);assert.equal(sales.length,0);console.log('PASS POS mode selection from shift entry, Event round trip and restored unpaid storefront cart without a sale');
 await page.locator('#mobilePosAction').click();await page.locator('.tkn-qty-stepper button[aria-label="เพิ่มจำนวน"]').click();
 assert.match(await page.locator('#netTotal').textContent(),/180/);await page.locator('#posExtraOptions>summary').click();await page.locator('#discount').fill('10');assert.match(await page.locator('#posPricingSummary').textContent(),/10/);
 assert.ok(await page.locator('.cart-item').evaluate(row=>row.querySelector('.cart-info').getBoundingClientRect().bottom<=row.querySelector('.cart-controls').getBoundingClientRect().top),'Cart controls must not cover product details');
 await page.screenshot({path:'test-results/mobile-pos-cart.png'});
 await page.locator('.tkn-mobile-dock [data-route-key=scan]').click();await page.locator('#manualCode').fill('00001234');await page.locator('#manualSearchForm button').click();
 await page.locator('#resultPanel h2').filter({hasText:products[0].name}).waitFor();await page.waitForFunction(()=>document.querySelector('#mobileMessage')?.textContent==='พบข้อมูลแล้ว');assert.equal(await page.locator('#cameraFrame').isVisible(),false);await fit(page);
 await page.screenshot({path:'test-results/mobile-stock-result.png'});
 await page.evaluate(()=>{window.ZXingBrowser={BrowserCodeReader:{listVideoInputDevices:async()=>[{deviceId:'synthetic',label:'back'}]},BrowserMultiFormatReader:class{async decodeFromConstraints(_constraints,video){const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const stream=canvas.captureStream(1);window.mobileSyntheticStream=stream;video.srcObject=stream;canvas.getContext('2d').fillRect(0,0,320,240);video.play().catch(()=>{});return {stop:()=>stream.getTracks().forEach(track=>track.stop())};}}};});
 await page.locator('#startCameraBtn').click();await page.waitForFunction(()=>document.body.classList.contains('tkn-camera-active'));assert.equal(await page.locator('#cameraFrame').isVisible(),true);await page.locator('#stopCameraBtn').click();await page.waitForFunction(()=>!document.body.classList.contains('tkn-camera-active'));assert.equal(await page.evaluate(()=>window.mobileSyntheticStream.getTracks().every(track=>track.readyState==='ended')),true);
 await page.locator('.tkn-mobile-dock [data-route-key=pos]').click();await page.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);
 assert.equal(await page.locator('#cart input[type=number]').inputValue(),'2');assert.match(await page.locator('#netTotal').textContent(),/170/);
 await page.locator('#mobilePosCartTab').click();await page.locator('#mobilePosAction').click();await page.locator('#paymentDialog[open]').waitFor();
 await page.locator('#paymentDialogReceived').fill('100');assert.equal(await page.locator('#confirmPayment').isDisabled(),true);await page.locator('#paymentDialogReceived').fill('200');assert.match(await page.locator('#paymentDialogChange').textContent(),/30/);
 await page.locator('#payment').selectOption('TRANSFER');await page.screenshot({path:'test-results/mobile-pos-payment.png'});
 await page.locator('#paymentForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await page.locator('#paymentSuccessDialog[open]').waitFor();assert.equal(sales.length,1);assert.equal(sales[0].p_items[0].unit_price,90);assert.equal(sales[0].p_items[0].quantity,2);
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith('tkn_pos_draft:')).length),0);
 console.log('PASS mobile promotion creation, 1005-product paging, stock lookup, cart preservation and a single payment');
 await ready(page,'stock-promotions.html');await page.waitForFunction(()=>document.querySelector('#resultSummary').textContent.includes('1,005'));await page.locator('[data-promo-view=active]').click();await page.locator('[data-deactivate]').first().click();await page.waitForFunction(()=>document.querySelectorAll('#activePromos .active-item').length===1);assert.equal(promotions.length,1);
 for(const width of [320,390,768,1024,1194]){await page.setViewportSize({width,height:844});for(const route of ['pos.html','mobile-stock-check.html','stock-promotions.html']){await ready(page,route);await fit(page);if(route==='stock-promotions.html')await page.waitForFunction(()=>document.querySelector('#resultSummary').textContent.includes('1,005'));
  if(width>=768&&width<=1024){
   if(route==='pos.html'){assert.equal(await page.locator('.search-card').isVisible(),true);assert.equal(await page.locator('.cart-card').isVisible(),true);assert.equal(await page.locator('.summary').isVisible(),true);const products=await page.locator('.search-card').boundingBox(),cart=await page.locator('.cart-card').boundingBox();assert.ok(products.x+products.width<=cart.x+1,'Tablet shows products beside cart');await page.locator('#search').fill('00001234');await page.locator('#searchButton').click();await page.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length>0);assert.equal(await page.locator('#mobilePosAction').textContent(),'ชำระเงิน');await page.locator('#mobilePosAction').click();await page.locator('#paymentDialog[open]').waitFor();await page.locator('#cancelPayment').click();await page.screenshot({path:'test-results/task-pos-'+width+'.png',fullPage:true});}
   if(route==='mobile-stock-check.html'){const tools=await page.locator('.tkn-stock-tools').boundingBox(),detail=await page.locator('.tkn-stock-detail').boundingBox();assert.ok(tools.x+tools.width<=detail.x+1,'Tablet stock lookup and result are side by side');await page.locator('#manualCode').fill('00001234');await page.locator('#manualSearchForm button').click();await page.locator('#resultPanel h2').filter({hasText:products[0].name}).waitFor();await page.screenshot({path:'test-results/task-stock-'+width+'.png',fullPage:true});}
   if(route==='stock-promotions.html'){assert.equal(await page.locator('#promoProductPanel').isVisible(),true);assert.equal(await page.locator('#promoEditorPanel').isVisible(),true);const picker=await page.locator('#promoProductPanel').boundingBox(),editor=await page.locator('.editor-card').boundingBox();assert.ok(picker.x+picker.width<=editor.x+1,'Tablet promotion picker and editor are side by side');assert.equal(await page.locator('[data-promo-view=editor]').isVisible(),false);await page.locator('[data-promo-view=picker]').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('[data-promo-view=active]').getAttribute('aria-selected'),'true');await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('[data-promo-view=picker]').getAttribute('aria-selected'),'true');await page.screenshot({path:'test-results/task-promotions-'+width+'.png',fullPage:true});}
  }
 }}
 await page.setViewportSize({width:768,height:844});
 await ready(page,'pos.html');await page.screenshot({path:'test-results/mobile-pos-768.png'});
 await page.setViewportSize({width:390,height:844});await ready(page,'pos.html');await page.locator('#search').focus();await page.setViewportSize({width:390,height:500});await page.waitForFunction(()=>document.body.classList.contains('tkn-keyboard-open'));assert.equal(await page.locator('.tkn-mobile-dock').isVisible(),false);await page.locator('#search').blur();await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>!document.body.classList.contains('tkn-keyboard-open'));
 console.log('PASS phone, portrait/landscape tablet and desktop layouts; side-by-side sale/stock/promotion workspaces and one-step tablet payment');
 await context.close();
 const pending=await contextFor({savedShift:true}),pendingPage=await pending.newPage();track(pendingPage);
 await pending.addInitScript(({user,branch,shift,product})=>{if(sessionStorage.getItem('tkn_test_pending_seeded'))return;sessionStorage.setItem('tkn_test_pending_seeded','1');sessionStorage.setItem(`tkn_pos_draft:${user.id}:${branch.id}:${shift.shift_id}`,JSON.stringify({state:'PAYMENT_PENDING',saved_at:Date.now(),payload:{branch:branch.id,items:[{...product,qty:1,price:90,stock:12}]}}));},{user,branch,shift,product:products[0]});
 await ready(pendingPage,'pos.html');await pendingPage.waitForFunction(()=>document.querySelector('#actionMsg').textContent.includes('ยังไม่ยืนยันผลชำระเงิน'));assert.equal(await pendingPage.locator('#cart .cart-item').count(),0);assert.equal(sales.length,1);
 await pendingPage.locator('#search').fill('00001234');await pendingPage.locator('#searchButton').click();await pendingPage.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);assert.equal(await pendingPage.evaluate(()=>JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(key=>key.startsWith('tkn_pos_draft:')))).state),'EDITING');await ready(pendingPage,'mobile-stock-check.html');await ready(pendingPage,'pos.html');await pendingPage.waitForFunction(()=>document.querySelectorAll('#cart .cart-item').length===1);await pending.close();
 const staff=await contextFor({role:'staff',savedShift:true}),staffPage=await staff.newPage();track(staffPage);await ready(staffPage,'pos.html');assert.equal(await staffPage.locator('.tkn-mobile-dock [data-route-key=promotions]').count(),0);assert.equal(await staffPage.locator('a[data-route-key=createUser]').count(),0);await staffPage.locator('.tkn-mobile-menu').click();await staffPage.locator('#tknLauncherMenuSearch').fill('สร้างผู้ใช้');await staffPage.locator('.tkn-app-launcher .tkn-menu-empty:visible').waitFor();assert.equal(await staffPage.locator('.tkn-app-launcher a[data-route-key=createUser]').count(),0);await staffPage.keyboard.press('Escape');await staffPage.keyboard.press('Escape');await staff.close();
 const counterOnly=await contextFor({role:'staff',savedShift:true,counterOnly:true}),counterPage=await counterOnly.newPage();track(counterPage);await ready(counterPage,'pos.html');await counterPage.waitForFunction(()=>document.querySelector('body>.tkn-pos-modes [data-pos-mode=store]')?.getAttribute('href')==='./pos.html');assert.equal(await counterPage.locator('body>.tkn-pos-modes [data-pos-mode=event]').getAttribute('aria-disabled'),'true');assert.equal(await counterPage.locator('body>.tkn-pos-modes [data-pos-mode=event]').getAttribute('href'),null);await counterOnly.close();
 const desktop=await contextFor({width:1440,savedShift:true}),desktopPage=await desktop.newPage();track(desktopPage);await ready(desktopPage,'pos.html');assert.equal(await desktopPage.locator('.summary').isVisible(),true);assert.equal(await desktopPage.locator('#mobilePosBar').isVisible(),false);await desktopPage.screenshot({path:'test-results/desktop-pos-after-mobile.png'});await desktop.close();
 const failed=await contextFor({savedShift:true}),failedPage=await failed.newPage();track(failedPage);failLoading=true;await ready(failedPage,'stock-promotions.html');await failedPage.waitForFunction(()=>document.querySelector('#message').textContent.includes('โหลดข้อมูลไม่ครบ'));assert.equal(await failedPage.locator('#createPromoBtn').isDisabled(),true);assert.equal(await failedPage.locator('#productBody tr').count(),0);failLoading=false;await failed.close();
 assert.deepEqual(errors,[]);assert.equal(hardwarePosts,0);
 fs.writeFileSync('test-results/mobile-workflows.json',JSON.stringify({status:'passed',widths:[320,390,768,1024,1194,1440],tabletWorkspaces:true,tabletPayment:true,catalogProducts:1005,promotionsCreated:2,salesCreated:sales.length,cartSurvivesNavigation:true,staffPermissionsRespected:true,partialLoadBlocked:true,physicalHardwareCommands:hardwarePosts,errors},null,2));
 console.log('PASS staff navigation, desktop layout and partial-load protection; no physical printer commands');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

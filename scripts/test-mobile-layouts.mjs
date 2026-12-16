import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';

// Real page markup and SDK, with isolated API fixtures. Never writes store data.
const umd=fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8');
const user={id:'10000000-0000-4000-8000-000000000001',email:'layout@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const branch={id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'สาขาทดสอบ',is_active:true};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const access={user_id:user.id,email:user.email,role:'owner',full_name:'เจ้าของทดสอบ',is_active:true,branch_id:branch.id,permissions};
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture';
const session={access_token:token,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const errors=[],writes=[],results=[];
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
fs.mkdirSync('test-results/mobile-layouts',{recursive:true});

async function reachable(locator){
 await locator.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 return locator.evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>0&&r.height>0&&(hit===node||node.contains(hit));});
}
try{
 for(const width of [320,390,768,1025,1100,1200,1280,1920]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=1024,hasTouch:width<=1024,locale:'th-TH',timezoneId:'Asia/Bangkok',serviceWorkers:'block'});
  await context.addInitScript(session=>localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session)),session);
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());let data=[];
   if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_layout_fixture_12345'};"});
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?`if(!window.supabase){const s=document.createElement('script');s.text=${JSON.stringify(umd)};document.head.append(s);}export const createClient=window.supabase.createClient;`:umd});
   if(url.hostname==='cdn.jsdelivr.net'&&/chart/i.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:'window.Chart=class{constructor(_node,config){this.data=config.data}update(){}destroy(){}};'});
   if(['17890','17891'].includes(url.port))return route.fulfill({status:503,contentType:'application/json',body:'{"ok":false}'});
   if(url.hostname!=='inventory-test.supabase.co')return route.continue();
   if(url.pathname.includes('/rpc/')){
    const name=url.pathname.split('/').pop();
    if(name==='current_access_context')data=access;
    else if(name==='get_dashboard_scope_v1')data={scope:{label:'ทุกสาขา'},summary:{total_stock_quantity:38,on_hand_quantity:35,in_transit_quantity:3,total_products:1},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};
    else if(!/^(get_|list_|find_|search_|current_|catalog_|export_)/.test(name)&&!/(_get_|_list_|_recent_|_catalog|_status)/.test(name)&&!['tkn_public_app_settings','tkn_admin_get_system_settings'].includes(name))writes.push(name);
   }else if(url.pathname.startsWith('/auth/'))data=url.pathname.endsWith('/user')?user:session;
   else if(url.pathname.endsWith('/branches'))data=[branch];
   else if(['POST','PUT','PATCH','DELETE'].includes(req.method()))writes.push(url.pathname);
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)});
  });
  await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  if(width>1024){
   for(const route of ['stock-intake.html','stock-promotions.html','system-settings.html','universal-import.html','sort-pack-qr.html']){
    await page.goto(base+'/'+route);await page.locator('.tkn-desktop-sidebar').waitFor();await page.evaluate(()=>document.fonts.ready);
    const bounds=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));assert.ok(bounds.scroll<=bounds.width+1,route+' '+width+' '+JSON.stringify(bounds));
    const clipped=await page.evaluate(()=>[...document.querySelectorAll('main input,main select,main button')].filter(node=>{if(!node.checkVisibility()||getComputedStyle(node).visibility==='hidden')return false;for(let p=node.parentElement;p&&p!==document.body;p=p.parentElement)if(['auto','scroll'].includes(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth+1)return false;const r=node.getBoundingClientRect();return r.width>0&&(r.left<0||r.right>innerWidth+1);}).map(n=>n.id||n.className));assert.deepEqual(clipped,[],route+' controls fit '+width);
   }
   const sidebar=await page.locator('.tkn-desktop-sidebar').boundingBox(),rail=await page.locator('.sp-actionbar').boundingBox();assert.ok(rail.x>=sidebar.x+sidebar.width-1,'packing footer clears desktop sidebar '+width);
   assert.equal(await reachable(page.locator('#nextStepBtn')),true,'desktop next action reachable');
   await page.evaluate(()=>{const spacer=document.createElement('section');spacer.style.cssText='min-height:1300px;display:flex;align-items:flex-end';const button=document.createElement('button');button.id='layoutEndControl';button.textContent='ปุ่มท้ายหน้า';spacer.append(button);document.querySelector('.sp-actionbar').before(spacer);});
   for(const longHint of [false,true]){
    if(longHint)await page.locator('#actionHint').evaluate(n=>n.textContent='ตรวจสอบรายการสินค้าและจำนวนให้ครบก่อนดำเนินการขั้นตอนถัดไป '.repeat(5));
    await page.waitForTimeout(150);await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    const button=await page.locator('#layoutEndControl').boundingBox(),footer=await page.locator('.sp-actionbar').boundingBox();assert.ok(button.y+button.height<=footer.y-10,'end-of-page control clears resized footer '+width+' '+longHint);
   }
   await page.screenshot({path:'test-results/mobile-layouts/'+width+'-packing-footer.png'});results.push({width,desktopSidebar:true,footerReserve:true,desktopForms:true});await context.close();console.log('PASS desktop sidebar, footer and form layouts '+width);continue;
  }
  await page.goto(base+'/stock-intake.html');await page.locator('#queueSearch').waitFor();
  for(const id of ['refreshQueueBtn','queueSearch','queueSearchBtn','branchSelect','intakeNote','receiveBtn']){
   const rect=await page.locator('#'+id).boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=width+1,id+' fits '+width);
  }
  assert.ok(await page.locator('.intake-table-wrap').first().evaluate(node=>getComputedStyle(node).overflowX==='auto'));
  await page.screenshot({path:'test-results/mobile-layouts/'+width+'-intake.png'});

  await page.goto(base+'/offline.html');await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  assert.match(await page.locator('body').evaluate(node=>getComputedStyle(node).fontFamily),/Sarabun/);

  await page.goto(base+'/products-admin.html');await page.waitForFunction(()=>document.body.classList.contains('tkn-pa-mobile-v53121'));
  for(const id of ['categoryFilter','stockFilter','activeFilter','sortFilter'])assert.ok(await page.locator('#'+id).evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=16),id+' readable on mobile');
  await page.locator('#newBtn').click();
  await page.waitForFunction(()=>document.body.classList.contains('tkn-modal-active'));
  assert.equal(await page.locator('.tkn-mobile-dock').isVisible(),false);
  for(const height of [844,500]){
   await page.setViewportSize({width,height});await page.locator('#productName').focus();
   await page.waitForFunction(height=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tkn-viewport-h'))<=height,height);
   assert.equal(await reachable(page.locator('#productName')),true,'product input '+width+'x'+height);
   for(const id of ['saveBtn','saveAndNewBtn','cancelBtn','closeBtn'])assert.equal(await reachable(page.locator('#'+id)),true,id+' '+width+'x'+height);
   await page.screenshot({path:'test-results/mobile-layouts/'+width+'-product-'+height+'.png'});
  }
  await page.locator('#cancelBtn').click();await page.waitForFunction(()=>!document.body.classList.contains('tkn-modal-active'));
  await page.setViewportSize({width,height:844});await page.waitForFunction(()=>!document.body.classList.contains('tkn-keyboard-open'));
  assert.equal(await page.locator('.tkn-mobile-dock').isVisible(),true);

  await page.goto(base+'/stock-promotions.html');await page.locator('.tkn-mobile-topbar').waitFor();await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(150);
  const brand=await page.locator('.tkn-mobile-brand img').boundingBox();assert.ok(brand&&brand.y>=0,'mobile logo stays in viewport');
  await page.goto(base+'/sort-pack-qr.html');await page.locator('#nextStepBtn').waitFor();
  await page.waitForFunction(()=>document.querySelector('.sp-actionbar').getBoundingClientRect().bottom<=document.querySelector('.tkn-mobile-dock').getBoundingClientRect().top+1);
  assert.equal(await reachable(page.locator('#nextStepBtn')),true,'packing action above dock '+width);
  const next=await page.locator('#nextStepBtn').boundingBox();assert.ok(next.height>=44&&next.width>=44);
  if(width===390){await page.locator('#trackingInput').focus();await page.setViewportSize({width,height:500});await page.waitForFunction(()=>document.body.classList.contains('tkn-keyboard-open'));assert.equal(await page.locator('.sp-actionbar').isVisible(),false);await page.locator('#trackingInput').blur();await page.setViewportSize({width,height:844});await page.locator('.sp-actionbar').waitFor();}

  await page.goto(base+'/dashboard.html');await page.waitForFunction(()=>document.querySelector('#totalStockQuantity')?.dataset.liveNumberValue==='38');
  assert.equal(await page.locator('.dashboard-date-range-inline').isVisible(),false);
  await page.locator('#mobileDashboardDates').click();assert.equal(await page.locator('.dashboard-date-range-inline').isVisible(),true);
  await page.locator('#dashboardRangePreset').selectOption('CUSTOM');await page.locator('#dashboardStartDate').fill('2026-12-14');await page.locator('#dashboardEndDate').fill('2026-12-13');
  await page.locator('#applyDashboardRange').click();await page.waitForFunction(()=>document.querySelector('#dashboardRangeMessage').textContent.includes('วันที่'));
  assert.equal(await page.locator('.dashboard-date-range-inline').isVisible(),true,'invalid dates stay editable');
  await page.locator('#dashboardEndDate').fill('2026-12-14');await page.locator('#applyDashboardRange').click();
  await page.waitForFunction(()=>document.querySelector('#mobileDashboardDates').getAttribute('aria-expanded')==='false');
  assert.equal(await page.locator('.dashboard-date-range-inline').isVisible(),false);
  await page.screenshot({path:'test-results/mobile-layouts/'+width+'-dashboard.png'});
  await page.setViewportSize({width:1440,height:900});assert.equal(await page.locator('#mobileDashboardDates').isVisible(),false);assert.equal(await page.locator('.dashboard-date-range-inline').isVisible(),true);
  results.push({width,stockIntake:true,offline:true,productModal:true,keyboardHeight:500,packingAction:true,dashboardDates:true});
  await context.close();console.log('PASS mobile layout regressions '+width);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 fs.writeFileSync('test-results/mobile-layouts/report.json',JSON.stringify({status:'passed',results,errors,writes},null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const user={id:'10000000-0000-4000-8000-000000000001',email:'sidebar@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const access={user_id:user.id,email:user.email,role:'owner',full_name:'ผู้ดูแลทดสอบ',is_active:true,permissions};
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user};
let browser,brandingGate,releaseBranding,accessGate,releaseAccess;const errors=[],writes=[];
try{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1280,height:844},serviceWorkers:'block'});
 await context.addInitScript(session=>{
  localStorage.setItem('sb-obsolete-auth-token','{invalid');localStorage.setItem('sb-sidebar-test-auth-token',JSON.stringify(session));window.__sidebarFrames=[];
  sessionStorage.setItem('tkn_access_context_v3',JSON.stringify({savedAt:Date.now(),data:{user_id:'previous-account',role:'cashier',is_active:true,permissions:['pos.use']}}));
  const sample=()=>{if(document.body&&document.documentElement.classList.contains('tkn-shell-reserved')&&innerWidth>1024)window.__sidebarFrames.push({padding:parseFloat(getComputedStyle(document.body).paddingLeft),width:document.querySelector('.tkn-desktop-sidebar')?.getBoundingClientRect().width||null});if(window.__sidebarFrames.length<200)requestAnimationFrame(sample);};requestAnimationFrame(sample);
 },session);
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());let data=[];
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://sidebar-test.supabase.co',publishableKey:'sb_publishable_sidebar_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&/chart/i.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:'window.Chart=class{constructor(_node,config){this.data=config.data}update(){}destroy(){}};'});
  if(['17890','17891'].includes(url.port))return route.fulfill({status:503,contentType:'application/json',body:'{}'});
  if(url.hostname!=='sidebar-test.supabase.co')return route.continue();
  if(url.pathname.startsWith('/auth/'))data=url.pathname.endsWith('/user')?user:session;
  else if(url.pathname.includes('/rpc/')){
   const name=url.pathname.split('/').pop();if(name==='current_access_context'){if(accessGate)await accessGate;data=access;}
   else if(name==='tkn_public_app_settings'){if(brandingGate)await brandingGate;data={company_name:'โลโก้อัปเดตภายหลัง',company_short_name:'โลโก้อัปเดตภายหลัง',logo_url:'./assets/tkn-company-logo.png'};}
   else if(name==='get_dashboard_scope_v1')data={summary:{},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};
   else if(name==='catalog_products_page_v1')data={items:[],total:0,page:1,page_size:50,summary:{total:0,active:0,low:0,out:0}};
   else if(name==='event_catalog_v1')data={events:[],branches:[],cashiers:[],can_manage:true,event_only:false};
   else if(!/^(get_|list_|find_|search_|current_|catalog_|export_)/.test(name)&&!/(_get_|_list_|_catalog|_status)/.test(name))writes.push(name);
  }else if(url.pathname.endsWith('/branches'))data=[{id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'สาขาทดสอบ',is_active:true}];
  else if(['POST','PUT','PATCH','DELETE'].includes(req.method()))writes.push(url.pathname);
  return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)}).catch(()=>{});
 });
 await context.routeWebSocket(/sidebar-test\.supabase\.co/,socket=>socket.close());
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));brandingGate=new Promise(resolve=>releaseBranding=resolve);accessGate=new Promise(resolve=>releaseAccess=resolve);
 await page.goto(base+'/products-admin.html');assert.equal(await page.locator('.tkn-desktop-sidebar').count(),0);assert.equal(await page.locator('body').evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft)),284);releaseAccess();accessGate=null;await page.locator('.tkn-desktop-sidebar').waitFor();
 assert.equal(await page.locator('.tkn-desktop-sidebar').count(),1);assert.equal(await page.locator('body').evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft)),284);
 const authLeft=await page.evaluate(()=>{const loading=document.body.classList.contains('tkn-auth-loading');document.body.classList.add('tkn-auth-loading');const left=getComputedStyle(document.body,'::before').left;if(!loading)document.body.classList.remove('tkn-auth-loading');return left;});assert.equal(authLeft,'284px');
 await page.evaluate(()=>{window.__fixedSidebar=document.querySelector('.tkn-desktop-sidebar');});releaseBranding();brandingGate=null;await page.waitForFunction(()=>document.querySelector('.tkn-shell-brand').getAttribute('aria-label')==='โลโก้อัปเดตภายหลัง');
 assert.equal(await page.evaluate(()=>document.querySelector('.tkn-desktop-sidebar')===window.__fixedSidebar),true);
 await page.addScriptTag({url:base+'/js/app-shell-v5-19.js?duplicate-test=1'});assert.equal(await page.locator('.tkn-desktop-sidebar').count(),1);
 await page.evaluate(()=>{const spacer=document.createElement('section');spacer.style.height='2000px';document.querySelector('main').append(spacer);window.dispatchEvent(new Event('resize'));const dialog=document.createElement('dialog');dialog.id='sidebarTestDialog';dialog.textContent='ทดสอบหน้าต่าง';document.body.append(dialog);dialog.showModal();});
 assert.equal(await page.locator('.tkn-desktop-sidebar').evaluate(node=>node.getBoundingClientRect().width),284);await page.locator('#sidebarTestDialog').evaluate(node=>node.close());
 await page.evaluate(()=>{document.querySelector('.tkn-shell-desktop-menu').scrollTop=500;});await page.waitForFunction(()=>Number(sessionStorage.getItem('tkn_shell_menu_scroll:10000000-0000-4000-8000-000000000001'))>0);
 const menuPosition=await page.locator('.tkn-shell-desktop-menu').evaluate(node=>node.scrollTop);
 fs.mkdirSync('test-results/sidebar',{recursive:true});await page.screenshot({path:'test-results/sidebar/layout-1280.png'});
 const salesMenu=await page.locator('.tkn-desktop-sidebar a[data-route-key]').evaluateAll(nodes=>nodes.map(node=>[node.dataset.routeKey,node.getAttribute('href')]));
 for(const target of ['stock-promotions.html','event-pos.html','dashboard.html']){
  await page.goto(base+'/'+target);await page.locator('.tkn-desktop-sidebar').waitFor();await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('body').evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft)),284);assert.equal(await page.locator('.tkn-desktop-sidebar').evaluate(node=>node.getBoundingClientRect().width),284);
  assert.deepEqual(await page.locator('.tkn-desktop-sidebar a[data-route-key]').evaluateAll(nodes=>nodes.map(node=>[node.dataset.routeKey,node.getAttribute('href')])),salesMenu);
  assert.ok(Math.abs(await page.locator('.tkn-shell-desktop-menu').evaluate(node=>node.scrollTop)-menuPosition)<2,'Menu scroll survives navigation');
  const frames=await page.evaluate(()=>window.__sidebarFrames);assert.ok(frames.length);assert.ok(frames.every(frame=>frame.padding===284&&(!frame.width||frame.width===284)),'Sidebar space is reserved from the first layout frame');
 }
 await page.evaluate(async()=>{window.__fixedSidebar=document.querySelector('.tkn-desktop-sidebar');await window.TKNDashboardRange.reload({quiet:true});});assert.equal(await page.evaluate(()=>document.querySelector('.tkn-desktop-sidebar')===window.__fixedSidebar),true);
 for(const width of [1025,1280,1920]){await page.setViewportSize({width,height:844});assert.equal(await page.locator('.tkn-desktop-sidebar').evaluate(node=>node.getBoundingClientRect().width),284);assert.equal(await page.locator('body').evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft)),284);}
 await page.keyboard.press('Control+k');assert.equal(await page.locator('#tknDesktopMenuSearch').evaluate(node=>node===document.activeElement),true);await page.locator('#tknDesktopMenuSearch').fill('ไม่มีเมนูนี้');await page.locator('.tkn-desktop-sidebar .tkn-menu-empty:visible').waitFor();await page.locator('#tknDesktopMenuSearch').fill('โปรโมชั่น');assert.equal(await page.locator('.tkn-desktop-sidebar a[data-route-key=promotions]:visible').count(),1);await page.keyboard.press('Escape');assert.equal(await page.locator('#tknDesktopMenuSearch').inputValue(),'');assert.ok(await page.locator('#tknQuickActions a').count());
 console.log('PASS first-frame reservation, delayed branding, duplicate-script protection, realtime refresh, dialogs, desktop widths and persisted menu scroll');
 for(const width of [320,390,768,1024]){await page.setViewportSize({width,height:844});assert.equal(await page.locator('.tkn-desktop-sidebar').isVisible(),false);assert.equal(await page.locator('body').evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft)),0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('.tkn-mobile-menu').click();await page.locator('.tkn-app-launcher.is-open').waitFor();await page.locator('#tknLauncherMenuSearch').fill('Event');assert.equal(await page.locator('.tkn-app-launcher a[data-route-key=pos]:visible').count(),1);await page.keyboard.press('Escape');assert.equal(await page.locator('.tkn-app-launcher').evaluate(node=>node.classList.contains('is-open')),true);if(width===390){await page.locator('#tknLauncherMenuSearch').focus();await page.setViewportSize({width,height:500});await page.waitForFunction(()=>document.body.classList.contains('tkn-keyboard-open'));const search=await page.locator('#tknLauncherMenuSearch').boundingBox();assert.ok(search.y>=0&&search.y+search.height<=500);await page.locator('.tkn-app-launcher-close').focus();await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('.tkn-app-launcher .tkn-logout-btn').evaluate(node=>node===document.activeElement),true);await page.keyboard.press('Tab');await page.setViewportSize({width,height:844});}await page.keyboard.press('Escape');assert.equal(await page.locator('.tkn-mobile-menu').getAttribute('aria-expanded'),'false');if(width===390)await page.screenshot({path:'test-results/sidebar/layout-390.png'});}
 await page.goto(base+'/offline.html');assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('tkn-shell-reserved')),false);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);console.log('PASS mobile menus, public pages and no production/hardware writes');await context.close();
}finally{releaseAccess?.();releaseBranding?.();await browser?.close();await new Promise(resolve=>server.close(resolve));}

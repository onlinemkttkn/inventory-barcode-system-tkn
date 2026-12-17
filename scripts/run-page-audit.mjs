import fs from 'node:fs';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
import {runFullPageAudit} from './test-full-page-audit.mjs';
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const user={id:'10000000-0000-4000-8000-000000000001',email:'page-audit@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m=>m[1]).concat(['member.view','member.create','member.apply','member.history','member.all_branches']))];
const branch={id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'คลังทดสอบ',is_active:true};
const categories=[{id:'30000000-0000-4000-8000-000000000001',code:'GENERAL',name:'ทั่วไป',is_active:true}];
const access={user_id:user.id,email:user.email,full_name:'ผู้ตรวจระบบ',role:'owner',is_active:true,branch_id:null,permissions};
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
let browser,page;const errors=[];
try{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({serviceWorkers:'block'});
 await context.addInitScript(session=>localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session)),session);
 const sdk=fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8');
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),name=url.pathname.split('/').pop();
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_page_audit_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?'if(!window.supabase){const s=document.createElement("script");s.text='+JSON.stringify(sdk)+';document.head.append(s);}export const createClient=window.supabase.createClient;':sdk});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('xlsx@')){const file='test-results/receiving/xlsx.js';return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(file,'utf8')});}
  if(['17890','17891'].includes(url.port))return route.fulfill({status:503,body:'{}'});
  if(url.hostname!=='inventory-test.supabase.co'){if(url.hostname.endsWith('.supabase.co'))throw Error('Production connection blocked');return route.continue();}
  let data=[];
  if(url.pathname.startsWith('/auth/'))data=name==='user'?user:session;
  else if(url.pathname.includes('/rpc/')){
   if(name==='current_access_context')data=access;
   else if(name==='tkn_public_app_settings')data={};
   else if(name==='get_dashboard_scope_v1'||name==='get_dashboard_range_v5_13')data={scope:{label:'ทุกสาขา'},summary:{},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};
   else if(name==='catalog_products_page_v1')data={items:[],total:0,page:1,page_size:50,summary:{total:0,active:0,low:0,out:0}};
   else if(name==='admin_access_control_catalog')data={roles:[{code:'owner',id:'owner',name_th:'เจ้าของ'}],permissions:[],role_permissions:[],branches:[branch]};
   else if(name==='admin_list_users')data=[{user_id:user.id,email:user.email,role_code:'owner',is_active:true}];
   else if(name==='cashier_setup_status')data={is_configured:false};
  }else if(name==='branches')data=[branch];else if(name==='categories')data=categories;else if(name==='units')data=[{id:'64000000-0000-4000-8000-000000000001',name:'ชิ้น'}];
  return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)}).catch(()=>{});
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.dismiss());
 await runFullPageAudit({context,page,base,user,access,branch,categories});await context.close();
}catch(error){console.error(error);console.log(JSON.stringify({url:page?.url(),errors,body:page?await page.locator('body').innerText().then(s=>s.slice(-1800)).catch(()=>null):null}));process.exitCode=1;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}

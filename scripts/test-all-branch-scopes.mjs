import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const umd=fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8');
const user={id:'10000000-0000-4000-8000-000000000001',email:'scope@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const category='30000000-0000-4000-8000-000000000001';
const branches=['A','B','C'].map((name,index)=>({id:'20000000-0000-4000-8000-00000000000'+(index+1),code:'BR00'+(index+1),name:'สาขา '+name,is_active:index!==2}));
const products=Array.from({length:1005},(_,index)=>({id:'40000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),product_code:index===0?'00001234':'SKU-'+String(index+1).padStart(4,'0'),barcode:index===0?'8850000000123':'SKU-'+String(index+1).padStart(4,'0'),name:index===0?'สินค้ารวมหลายสาขา':'สินค้าทดสอบ '+String(index+1).padStart(4,'0'),category_id:category,is_active:true,cost_price:10,selling_price:20,minimum_stock:5,quantity:999}));
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const access={user_id:user.id,email:user.email,role:'owner',full_name:'เจ้าของทดสอบ',is_active:true,branch_id:branches[0].id,permissions};
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture';
const session={access_token:token,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const positions=branches.map((branch,index)=>({branch_id:branch.id,branch_name:branch.name,product_id:products[0].id,on_hand_quantity:[10,20,5][index],in_transit_quantity:index===1?3:0,total_quantity:[10,23,5][index],in_box_quantity:index===0?4:0,outside_box_quantity:[6,20,5][index]}));
const calls=[],errors=[];let legacyProductReads=0,failDashboard=false;
function scope(p){
 const pos=p.p_product_id&&p.p_product_id!==products[0].id?[]:positions.filter(row=>!p.p_branch_id||row.branch_id===p.p_branch_id),sum=field=>pos.reduce((total,row)=>total+row[field],0);
 let base=products.filter(row=>(!p.p_branch_id||row.id===products[0].id)&&(!p.p_product_id||row.id===p.p_product_id)&&(!p.p_search||(row.name+' '+row.product_code+' '+row.barcode).toLowerCase().includes(p.p_search.toLowerCase()))).map(row=>({...row,product_id:row.id,product_name:row.name,unit_name:'ชิ้น',on_hand_quantity:row.id===products[0].id?sum('on_hand_quantity'):0,in_transit_quantity:row.id===products[0].id?sum('in_transit_quantity'):0,total_quantity:row.id===products[0].id?sum('total_quantity'):0}));
 const total=field=>base.reduce((s,row)=>s+row[field],0),summary={total_products:base.length,total_categories:1,out_of_stock_count:base.filter(row=>row.total_quantity===0).length,low_stock_count:0,total_stock_quantity:total('total_quantity'),on_hand_quantity:total('on_hand_quantity'),in_transit_quantity:total('in_transit_quantity'),in_box_quantity:base.some(row=>row.id===products[0].id)?sum('in_box_quantity'):0,outside_box_quantity:base.some(row=>row.id===products[0].id)?sum('outside_box_quantity'):0,stock_cost_value:total('total_quantity')*10,stock_sale_value:total('total_quantity')*20};
 const rows=base.filter(row=>!p.p_stock_state||p.p_stock_state==='out'&&row.total_quantity===0||p.p_stock_state==='ready'&&row.total_quantity>5),size=p.p_page_size||100,page=p.p_page||1;
 return {scope:{branch_id:p.p_branch_id||null,label:p.p_branch_id?branches.find(row=>row.id===p.p_branch_id).name:'ทุกสาขา (รวมทุกที่)'},summary,items:rows.slice((page-1)*size,page*size),total:rows.length,page,page_size:size,positions:pos,boxes:pos.some(row=>row.branch_id===branches[0].id)?[{box_code:'TKN-B-SCOPE-A',branch_name:branches[0].name,location_state:'WAREHOUSE',quantity:4}]:[]};
}
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'th-TH',timezoneId:'Asia/Bangkok',serviceWorkers:'block'});
 await context.addInitScript(session=>localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session)),session);
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());let data=[],status=200;
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_scope_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?`if(!window.supabase){const s=document.createElement('script');s.text=${JSON.stringify(umd)};document.head.append(s);}export const createClient=window.supabase.createClient;`:umd});
  if(url.hostname==='cdn.jsdelivr.net'&&/chart/i.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:'window.Chart=class{constructor(_node,config){this.data=config.data}update(){}destroy(){}};'});
  if(['127.0.0.1','localhost'].includes(url.hostname)&&['17890','17891'].includes(url.port))return route.fulfill({contentType:'application/json',body:'{"ok":false}'});
  if(url.hostname!=='inventory-test.supabase.co')return route.continue();
  if(url.pathname.includes('/rpc/')){
   const name=url.pathname.split('/').pop(),p=req.postDataJSON()||{};calls.push({name,p});
   if(name==='current_access_context')data=access;
   else if(name==='get_inventory_scope_v1')data=scope(p);
   else if(name==='get_dashboard_scope_v1'){
    if(failDashboard){failDashboard=false;status=503;data={message:'Simulated scoped dashboard failure'};}
    else{await new Promise(resolve=>setTimeout(resolve,p.p_branch_id===branches[0].id?180:5));const inventory=scope({...p,p_page_size:10});data={scope:inventory.scope,summary:{...inventory.summary,sales_range:p.p_branch_id?[100,200,50][branches.findIndex(b=>b.id===p.p_branch_id)]:350,bills_range:p.p_branch_id?1:3},recent_inventory:[],recent_sales:[],top_products:[],daily_sales:[],operations:{}};}
   }else if(name==='get_reports_range_v5_16_1')data={summary:{bill_count:p.p_branch_id?1:3,gross_revenue:p.p_branch_id?[100,200,50][branches.findIndex(b=>b.id===p.p_branch_id)]:350},bills:[],items:[],returns:{},voids:{}};
   else if(name==='find_product_by_barcode')data=products.filter(row=>[row.product_code,row.barcode].includes(p.p_barcode));
   else data={};
  }else if(url.pathname.startsWith('/auth/'))data=url.pathname.endsWith('/user')?user:session;
  else{const table=url.pathname.split('/').pop();if(table==='branches')data=branches;else if(table==='categories')data=[{id:category,name:'ทดสอบ',is_active:true}];else if(table.startsWith('product_management')){legacyProductReads++;data=products.slice(0,1000);}else data=[];}
  return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)});
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 const metric=async(id,value)=>page.waitForFunction(({id,value})=>document.getElementById(id)?.dataset.liveNumberValue===String(value),{id,value});
 await page.goto(base+'/dashboard.html');await metric('totalStockQuantity',38);await metric('totalProducts',1005);assert.equal(legacyProductReads,0);assert.equal(calls.filter(row=>row.name==='get_dashboard_scope_v1').at(-1).p.p_branch_id,null);
 const dashboardScopeControl=page.locator('.tkn-dashboard-scope');if(await dashboardScopeControl.count()&&await dashboardScopeControl.evaluate(node=>!node.open))await dashboardScopeControl.locator('summary').click();
 await page.locator('#branchFilter').selectOption(branches[0].id);await page.locator('#branchFilter').selectOption(branches[1].id);await page.locator('#branchFilter').selectOption('');await metric('totalStockQuantity',38);await page.waitForTimeout(250);assert.equal(await page.locator('#totalStockQuantity').getAttribute('data-live-number-value'),'38');
 failDashboard=true;await page.locator('#branchFilter').selectOption(branches[1].id);await page.waitForFunction(()=>document.querySelector('#dashboardMessage').textContent.includes('โหลด Dashboard ไม่สำเร็จ'));assert.equal(await page.locator('#totalStockQuantity').textContent(),'-');await page.locator('#branchFilter').selectOption('');await metric('totalStockQuantity',38);
 await page.locator('[data-dashboard-product-route=all]').click();await page.waitForURL('**/branch-stock.html');await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('1,005'));assert.equal(await page.locator('#branch').inputValue(),'');assert.equal(await page.locator('#body tr').count(),100);assert.match(await page.locator('#stockScopeSummary').textContent(),/38/);
 for(let i=0;i<10;i++){await page.locator('#stockNext').click();await page.waitForFunction(n=>document.querySelector('#stockPage').textContent.startsWith('หน้า '+n+' /')&&document.querySelector('#message').textContent.startsWith('พบ '),i+2);}assert.equal(await page.locator('#body tr').count(),5);
 await page.locator('#stockState').selectOption('out');await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('1,004'));await page.locator('#stockState').selectOption('');await page.locator('#branch').selectOption(branches[1].id);await page.waitForFunction(()=>document.querySelector('#stockScopeSummary').textContent.includes('สาขา B'));assert.match(await page.locator('#stockScopeSummary').textContent(),/23/);
 await page.goto(base+'/mobile-stock-check.html');await page.locator('#workingBranch option[value="'+branches[0].id+'"]').waitFor({state:'attached'});await page.locator('#workingBranch').selectOption('');await page.locator('#manualCode').fill('00001234');await page.locator('#manualSearchForm button').click();await page.waitForFunction(()=>document.querySelector('[data-stock-total]')?.textContent==='38');
 await page.locator('[data-action=COUNT]').click();assert.equal(await page.locator('#countPanel').isVisible(),false);await page.locator('#workingBranch').selectOption(branches[1].id);await page.waitForFunction(()=>document.querySelector('[data-stock-total]')?.textContent==='23');await page.locator('[data-action=COUNT]').click();assert.equal(await page.locator('#systemQty').inputValue(),'20');await page.locator('#cancelCountBtn').click();await page.locator('#workingBranch').selectOption('');await page.waitForFunction(()=>document.querySelector('[data-stock-total]')?.textContent==='38');await page.screenshot({path:'test-results/all-branch-mobile-stock.png'});
 await page.goto(base+'/reports.html');await page.waitForFunction(()=>document.querySelector('#stats').textContent.includes('350'));assert.equal(calls.filter(row=>row.name==='get_reports_range_v5_16_1').at(-1).p.p_branch_id,null);await page.locator('#reportBranch').selectOption(branches[1].id);await page.waitForFunction(()=>document.querySelector('#stats').textContent.includes('200'));await page.locator('#reportBranch').selectOption('');await page.waitForFunction(()=>document.querySelector('#stats').textContent.includes('350'));
 assert.deepEqual(errors,[]);fs.writeFileSync('test-results/all-branch-scopes.json',JSON.stringify({status:'passed',allBranchStock:38,onHand:35,inTransit:3,catalogProducts:1005,allBranchSales:350,firstBranchNotForced:true,staleResponsesIgnored:true,legacyProductReads,errors},null,2));console.log('PASS all-branch dashboard, complete stock paging, scanner scope, transaction branch guard, report scope and stale/error responses');await context.close();
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

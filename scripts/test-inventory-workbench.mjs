import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const branchA='20000000-0000-4000-8000-000000000001',branchB='20000000-0000-4000-8000-000000000002';
const branchRows=[{id:branchA,code:'BR001',name:'คลังหลัก',is_active:true},{id:branchB,code:'BR002',name:'สาขาทดสอบ',is_active:true}];
const user={id:'10000000-0000-4000-8000-000000000001',email:'inventory-workbench@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(m=>m[1]))];
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.test',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,user};
const products=Array.from({length:1005},(_,i)=>({product_id:'40000000-0000-4000-8000-'+String(i).padStart(12,'0'),product_code:'WORK-'+String(i).padStart(5,'0'),barcode:'BC-'+i,product_name:i===1004?'Last %_,() product':'ทดสอบสินค้า '+String(i).padStart(5,'0')}));
const positions=new Map(),operations=new Map(),adjustments=[],receipts=[],unexpectedWrites=[],errors=[],requests=[];
const position=(b,p)=>{const key=b+':'+p;if(!positions.has(key))positions.set(key,{quantity:b===branchA?10:0,minimum_stock:1});return positions.get(key);};
const docs=Array.from({length:53},(_,i)=>({id:'50000000-0000-4000-8000-'+String(i).padStart(12,'0'),transfer_no:'TR-'+String(i).padStart(4,'0'),status:'IN_TRANSIT',source_branch_id:branchA,source_branch_name:'คลังหลัก',destination_branch_id:branchB,destination_branch_name:'สาขาทดสอบ',total_lines:2,total_quantity:3,sent_at:'2026-12-17T02:00:00Z'}));
let browser,page,viewOnly=false,delayA=false,failAdjustment=false,conflictAdjustment=false,failReceipt=false,failHub=false;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try{
 fs.mkdirSync('test-results/inventory-workbench',{recursive:true});
 const sdk=fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8');
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
 await context.addInitScript(session=>localStorage.setItem('sb-workbench-test-auth-token',JSON.stringify(session)),session);
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://workbench-test.supabase.co',publishableKey:'sb_publishable_inventory_test_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:sdk});
  if(['17890','17891'].includes(url.port))return route.fulfill({status:503,body:'{}'});
  if(url.hostname!=='workbench-test.supabase.co'){if(url.hostname.endsWith('.supabase.co'))throw Error('Production connection blocked');return route.continue();}
  let data=[],status=200;const name=url.pathname.split('/').pop();
  const reject=(message)=>{status=400;data={message};};
  if(url.pathname.startsWith('/auth/'))data=name==='user'?user:session;
  else if(url.pathname.includes('/rpc/')){
   const p=req.postDataJSON();requests.push({name,p});
   if(name==='current_access_context')data={user_id:user.id,email:user.email,role:viewOnly?'staff':'owner',is_active:true,branch_id:null,permissions:viewOnly?['inventory.view']:permissions};
   else if(name==='tkn_public_app_settings')data={};
   else if(name==='inventory_adjustment_page_v1'){
    const list=products.filter(r=>!p.p_search||[r.product_name,r.product_code,r.barcode].join(' ').toLowerCase().includes(p.p_search.toLowerCase()));
    data={items:list.slice((p.p_page-1)*p.p_page_size,p.p_page*p.p_page_size).map(r=>({...r,branch_id:p.p_branch_id,...position(p.p_branch_id,r.product_id)})),total:list.length,page:p.p_page};
    if(delayA&&p.p_branch_id===branchA)await delay(350);
   }else if(name==='inventory_adjust_stock_v1'){
    adjustments.push(p);const row=position(p.p_branch_id,p.p_product_id),saved=operations.get(p.p_idempotency_key);
    if(conflictAdjustment){conflictAdjustment=false;row.minimum_stock++;reject('STOCK_CHANGED_REFRESH_REQUIRED');}
    else if(saved)data={inventory:saved,replayed:true};
    else if(row.quantity!==p.p_expected_quantity||row.minimum_stock!==p.p_expected_minimum)reject('STOCK_CHANGED_REFRESH_REQUIRED');
    else{Object.assign(row,{quantity:p.p_quantity,minimum_stock:p.p_minimum_stock});operations.set(p.p_idempotency_key,{...row});data={inventory:{...row},replayed:false};if(failAdjustment){failAdjustment=false;status=500;data={message:'fixture timeout after commit'};}}
    await delay(80);
   }else if(name==='inventory_transfer_page_v1'){
    const rows=docs.filter(r=>r.destination_branch_id===p.p_destination_branch_id&&r.status==='IN_TRANSIT'&&(!p.p_search||r.transfer_no.includes(p.p_search)));
    data={items:rows.slice((p.p_page-1)*50,p.p_page*50),total:rows.length};if(delayA&&p.p_destination_branch_id===branchA)await delay(350);
   }else if(name==='inventory_transfer_detail_v1'){
    const document=docs.find(r=>r.id===p.p_transfer_id);assert.equal(document.destination_branch_id,p.p_destination_branch_id);data={document,items:products.slice(0,2).map((r,i)=>({...r,quantity_sent:i+1,quantity_received:document.status==='RECEIVED'?i+1:0}))};
   }else if(name==='inventory_receive_transfer_v1'){
    receipts.push(p);const row=docs.find(r=>r.id===p.p_transfer_id);assert.equal(row.destination_branch_id,p.p_destination_branch_id);const already=row.status==='RECEIVED';row.status='RECEIVED';data={document:row,already_received:already};
    if(failReceipt){failReceipt=false;status=500;data={message:'fixture receive timeout after commit'};}await delay(80);
   }else if(name==='inventory_hub_queue_v1'){
    if(failHub){status=500;data={message:'fixture queue unavailable'};}
    else{const rows=Array.from({length:p.p_branch_id===branchB?5:35},(_,i)=>({history_id:'H-'+i,box_code:'HUB-'+i,branch_name:p.p_branch_id===branchB?'สาขาทดสอบ':'คลังหลัก',sku_count:2,total_quantity:3,closed_at:'2026-12-17T02:00:00Z'})).filter(r=>!p.p_search||r.box_code.includes(p.p_search));data={items:rows.slice((p.p_page-1)*20,p.p_page*20),total:rows.length,total_quantity:rows.length*3};}
   }else if(!/^(get_|list_|find_|search_|current_|catalog_|export_)/.test(name)&&!/(_get_|_list_|_catalog|_status)/.test(name))unexpectedWrites.push(name);
  }else if(name==='branches')data=branchRows;
  else if(['POST','PATCH','PUT','DELETE'].includes(req.method()))unexpectedWrites.push(url.pathname);
  return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)}).catch(()=>{});
 });
 await context.routeWebSocket(/workbench-test\.supabase\.co/,socket=>socket.close());
 page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 const ready=async path=>{await page.goto(base+'/'+path);await page.locator('.tkn-desktop-sidebar').waitFor();};
 const waitMessage=text=>page.waitForFunction(text=>document.getElementById('message').textContent.includes(text),text);
 await ready('inventory-operations.html');await page.waitForFunction(()=>document.querySelector('#hubWaitingCount').textContent.includes('35'));assert.equal(await page.locator('#hubIntakeRows tr').count(),20);
 assert.equal(requests.filter(r=>r.name==='inventory_hub_queue_v1').at(-1).p.p_branch_id,null);await page.locator('#hubNext').click();await page.waitForFunction(()=>document.querySelectorAll('#hubIntakeRows tr').length===15);
 await page.locator('#tknInventoryBranchSelect').selectOption(branchB);await page.waitForFunction(()=>document.querySelector('#hubWaitingCount').textContent.includes('5 '));await page.waitForTimeout(200);assert.equal(await page.locator('#tknInventoryBranchSelect').inputValue(),branchB);
 await page.evaluate(()=>window.__hubRow=document.querySelector('#hubIntakeRows tr'));await page.evaluate(()=>TKNInventoryFlowV5312.reload({quiet:true}));assert.equal(await page.evaluate(()=>window.__hubRow===document.querySelector('#hubIntakeRows tr')),true);
 failHub=true;await page.locator('#hubReload').click();await page.waitForFunction(()=>document.querySelector('#hubIntakeState').textContent.includes('fixture queue unavailable'));assert.match(await page.locator('#hubWaitingCount').textContent(),/ไม่สำเร็จ/);failHub=false;await page.locator('#hubReload').click();
 console.log('PASS movement hub full queue counts, pagination, branch selection, stable refresh and explicit read failure');
 await ready('product-stock-admin.html');await waitMessage('1,005');assert.equal(await page.locator('#branch').inputValue(),branchB);assert.equal(await page.locator('#body tr[data-product]').count(),50);
 await page.evaluate(()=>{document.getElementById('search').value='Last %_,()';document.getElementById('search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});await waitMessage('พบ 1 ');assert.match(await page.locator('#body').textContent(),/Last/);
 const row=page.locator('#body tr[data-product]').first(),quantity=row.locator('[data-field=quantity]'),minimum=row.locator('[data-field=minimum]'),reason=row.locator('[data-field=reason]'),save=row.locator('[data-save]');
 await quantity.fill('');await reason.fill('ตรวจนับจริง');await save.click();await waitMessage('ยอดใหม่และขั้นต่ำ');assert.equal(adjustments.length,0);
 await quantity.fill('12.5');await reason.fill('abc');await save.click();await waitMessage('เหตุผลอย่างน้อย');assert.equal(adjustments.length,0);
 await reason.fill('ตรวจนับจริง');await save.dblclick();await waitMessage('ปรับสต็อกและบันทึกประวัติแล้ว');assert.equal(adjustments.length,1);assert.equal(adjustments[0].p_branch_id,branchB);assert.equal(await reason.inputValue(),'');assert.equal(await quantity.inputValue(),'12.5');
 await quantity.fill('13');await reason.fill('ทดสอบยอดถูกเปลี่ยน');await page.locator('#search').fill('unapplied search');await reason.focus();await page.evaluate(()=>TKNInventoryAdjust.reload({quiet:true}));assert.equal(await quantity.inputValue(),'13');assert.equal(await page.locator('#search').inputValue(),'unapplied search');assert.equal(await reason.evaluate(node=>node===document.activeElement),true);await page.locator('#search').fill('Last %_,()');conflictAdjustment=true;await save.click();await waitMessage('ยอดคงเหลือหรือขั้นต่ำเปลี่ยนแล้ว');assert.equal(await save.isDisabled(),true);await page.locator('#loadBtn').click();await waitMessage('พบ 1 ');assert.equal(await minimum.inputValue(),'2');
 await quantity.fill('14');await reason.fill('ทดสอบการส่งซ้ำ');failAdjustment=true;await save.click();await waitMessage('ยังไม่ยืนยันผล');const uncertainKey=adjustments.at(-1).p_idempotency_key;
 await page.reload();await waitMessage('1,005');await page.locator('#search').fill('Last %_,()');await page.locator('#search').press('Enter');await waitMessage('พบ 1 ');assert.match(await save.textContent(),/ตรวจผล/);assert.equal(await quantity.isDisabled(),true);await save.click();await waitMessage('ปรับสต็อกและบันทึกประวัติแล้ว');assert.equal(adjustments.at(-1).p_idempotency_key,uncertainKey);assert.equal(position(branchB,products[1004].product_id).quantity,14);
 delayA=true;await page.locator('#branch').selectOption(branchA);await page.locator('#branch').selectOption(branchB);await waitMessage('พบ 1 ');await page.waitForTimeout(400);assert.equal(await quantity.inputValue(),'14');assert.equal(await page.locator('#branch').inputValue(),branchB);delayA=false;
 await page.locator('#search').fill('');await page.locator('#search').press('Enter');await waitMessage('1,005');await page.locator('#adjustNext').click();await page.waitForFunction(()=>document.querySelector('#adjustPage').textContent.includes('2/'));await page.locator('#search').fill('NO-SUCH-PRODUCT');await page.locator('#loadBtn').click();await waitMessage('พบ 0 ');assert.match(await page.locator('#adjustPage').textContent(),/1\/1/);
 console.log('PASS adjustment across 1005 products, literal search, empty/reason validation, duplicate click, captured branch, minimum conflict, timeout replay across reload and stale-response rejection');
 await ready('transfer-receive.html');await waitMessage('53');assert.equal(await page.locator('#branch').inputValue(),branchB);assert.equal(await page.locator('#body tr').count(),50);await page.locator('#transferNext').click();await page.waitForFunction(()=>document.querySelectorAll('#body tr').length===3);await page.locator('#transferPrev').click();await page.waitForFunction(()=>document.querySelectorAll('#body tr').length===50);
 await page.locator('[data-detail]').first().click();await page.waitForFunction(()=>document.querySelectorAll('#transferDetailItems tbody tr').length===2);assert.equal(await page.locator('#confirmTransferReceipt').isDisabled(),true);assert.equal(await page.locator('#branch').isDisabled(),true);await page.locator('#cancelTransferDetail').click();assert.equal(receipts.length,0);
 await page.locator('[data-detail]').first().click();await page.waitForFunction(()=>document.querySelectorAll('#transferDetailItems tbody tr').length===2);await page.locator('#transferCountConfirmed').check();await page.locator('#confirmTransferReceipt').dblclick();await waitMessage('รับสินค้าเรียบร้อย');assert.equal(receipts.length,1);await page.waitForFunction(()=>document.querySelector('#transferPage').textContent.includes('52'));
 await page.locator('[data-detail]').first().click();await page.waitForFunction(()=>document.querySelectorAll('#transferDetailItems tbody tr').length===2);await page.locator('#transferCountConfirmed').check();failReceipt=true;await page.locator('#confirmTransferReceipt').click();await page.waitForFunction(()=>document.querySelector('#transferDetailMessage').textContent.includes('fixture receive timeout'));const uncertainTransfer=receipts.at(-1).p_transfer_id;await page.locator('#confirmTransferReceipt').click();await waitMessage('ไม่เพิ่มสต็อกซ้ำ');assert.equal(receipts.at(-1).p_transfer_id,uncertainTransfer);
 console.log('PASS destination-specific transfer paging, complete line review, cancellation, required physical-count acknowledgement, double click and uncertain receipt retry');
 for(const width of [320,390,768,1024,1280]){
  await page.setViewportSize({width,height:900});
  for(const name of ['inventory-operations.html','product-stock-admin.html','transfer-receive.html']){
   await page.goto(base+'/'+name);await page.locator('body.tkn-shell-ready').waitFor();if(name==='inventory-operations.html')await page.waitForFunction(()=>document.querySelector('#hubWaitingCount').textContent.includes('กล่องรอรับ'));else await waitMessage('พบ ');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,name+' '+width);
   assert.equal(await page.evaluate(()=>document.querySelector('.inventory-workspace-nav').getBoundingClientRect().bottom<=document.querySelector('main>header').getBoundingClientRect().top+1),true,'Inventory navigation overlaps header '+name+' '+width);
   if(name==='transfer-receive.html'){await page.locator('[data-detail]').first().click();await page.waitForFunction(()=>document.querySelectorAll('#transferDetailItems tbody tr').length===2);assert.equal(await page.evaluate(()=>{const b=document.getElementById('transferDetail').getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;}),true);}
   await page.screenshot({path:'test-results/inventory-workbench/'+name.replace('.html','')+'-'+width+'.png'});
  }
 }
 viewOnly=true;await page.evaluate(()=>{sessionStorage.clear();for(const key of Object.keys(localStorage))if(key.includes('access_context'))localStorage.removeItem(key);});await page.close();page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.goto(base+'/inventory-operations.html');await page.waitForFunction(()=>document.querySelector('#hubWaitingCount').textContent.includes('กล่องรอรับ'));assert.equal(await page.locator('.operation-card[href="./product-stock-admin.html"]').isVisible(),false);assert.equal(await page.locator('#hubIntakeOpen').isVisible(),false);
 await page.goto(base+'/product-stock-admin.html');await waitMessage('ดูอย่างเดียว');assert.equal(await page.locator('#body input').first().isDisabled(),true);assert.equal(await page.locator('[data-save]').first().isDisabled(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
 fs.writeFileSync('test-results/inventory-workbench/results.json',JSON.stringify({status:'passed',pages:3,widths:[320,390,768,1024,1280],catalogProducts:1005,initialTransfers:53,adjustmentAttempts:adjustments.length,receiptAttempts:receipts.length,unexpectedWrites,errors,productionStockChanges:0},null,2));
 console.log('PASS phone/tablet/desktop layouts, receipt dialog fit, permission-filtered hub and view-only adjustment controls; no production stock writes');
}catch(error){console.error(error);console.log(JSON.stringify({errors,requests:requests.slice(-8),body:page?await page.locator('body').innerText().then(s=>s.slice(-1800)).catch(()=>null):null}));process.exitCode=1;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}

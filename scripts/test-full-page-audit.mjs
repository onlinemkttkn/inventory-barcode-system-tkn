import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const Match=createRequire(import.meta.url)('../js/tkn-marketplace-match.js');
export async function runFullPageAudit({context,page,base,user,access,branch,categories}){
 const saleId='61000000-0000-4000-8000-000000000001',secondId='61000000-0000-4000-8000-000000000002',returnId='62000000-0000-4000-8000-000000000001';
 const product={id:'63000000-0000-4000-8000-000000000001',product_code:'AUDIT-SKU',name:'สินค้าตรวจระบบ',barcode:'AUDIT-BC',cost_price:50,selling_price:100,minimum_stock:1,vat_rate:7,is_active:true,category_id:categories[0].id,unit_id:'64000000-0000-4000-8000-000000000001',unit_name:'ชิ้น',quantity:10,stock_status:'IN_STOCK'};
 const products=[product,{...product,id:'63000000-0000-4000-8000-000000000002',product_code:'SECOND',barcode:'SHARED'},{...product,id:'63000000-0000-4000-8000-000000000003',product_code:'THIRD',barcode:'SHARED'}];
 const header={id:saleId,sale_no:'AUDIT-SALE',branch_id:branch.id,branch_name:branch.name,status:'COMPLETED',subtotal:190,discount_amount:0,net_total:190,received_amount:200,change_amount:10,payment_method:'CASH',created_at:'2026-12-17T02:00:00Z',cashier_display_name:'ผู้ขายทดสอบ',vat_rate:7,vat_included:true,vat_base_amount:177.57,vat_amount:12.43};
 const items=[{id:'65000000-0000-4000-8000-000000000001',sale_id:saleId,product_id:product.id,product_name:product.name,product_name_snapshot:product.name,product_code:product.product_code,product_code_snapshot:product.product_code,barcode_snapshot:product.barcode,quantity:2,unit_price:100,discount_amount:10,line_total:190}];
 const supplierRows=Array.from({length:1005},(_,i)=>({id:'SUP-'+i,supplier_code:'S-'+i,supplier_name:i===1004?'Last %_,() supplier':'ผู้จำหน่าย '+i,is_active:true,payment_terms_days:30,total_purchase_orders:0,total_purchase_value:0}));
 const saleRows=Array.from({length:1005},(_,i)=>({...header,id:i===0?saleId:i===1?secondId:'SALE-'+i,sale_no:i===0?'AUDIT-SALE':i===1004?'Last %_,() sale':'AUDIT-'+i,status:i===1?'PARTIAL_RETURN':'COMPLETED',total_lines:1,total_quantity:2}));
 const auditRows=Array.from({length:2005},(_,i)=>({id:i+1,action_type:'UPDATE_PRODUCT',entity_type:'PRODUCT',action_label:i===2004?'Last %_,() audit':'แก้ไขสินค้า '+i,created_at:header.created_at,user_name:'ผู้ตรวจ',branch_name:branch.name,details:{note:'ทดสอบ',quantity:i}}));
 const memberRows=Array.from({length:1005},(_,i)=>({id:'MEM-'+i,member_no:'M-'+i,full_name:'สมาชิก '+i,phone:'081'+String(i).padStart(7,'0'),branch_id:branch.id,branch_name:branch.name,created_at:header.created_at,updated_at:header.created_at,transaction_type:'EARN',points_change:1,points_before:0,points_after:1,points_balance:1,total_spent:100,total_visits:1,sale_no:header.sale_no}));
 let currentAccess=access,failSupplier=false,failReport=false,priceUpdates=[],supplierAttempts=[],supplierOperations=new Map(),voids=0,links=0,reprints=0,registration=0;
 const errors=[],unexpected=[],calls=[],surfaces=[],workflowChecks=[];
 const errorListener=e=>errors.push(e.message);page.on('pageerror',errorListener);
 await context.addInitScript(()=>{window.__auditPrints=0;window.print=()=>window.__auditPrints++;});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').pop();
  if(url.hostname==='unpkg.com'&&url.pathname.includes('@zxing/browser'))return route.fulfill({contentType:'text/javascript',body:'window.ZXingBrowser={BrowserMultiFormatReader:class{async decodeFromConstraints(){throw Error("fixture camera denied")}},BrowserCodeReader:{async listVideoInputDevices(){throw Error("fixture camera denied")}},NotFoundException:class extends Error{}};'});
  if(url.hostname!=='inventory-test.supabase.co')return route.fallback();
  let data,status=200,handled=true;const p=req.method()==='POST'?req.postDataJSON():{};
  if(url.pathname.includes('/rpc/')){
   calls.push({name:table,p});
   if(table==='current_access_context')data=currentAccess;
   else if(table==='business_records_page_v1'){
    const all=p.p_kind==='sales'?saleRows:p.p_kind==='suppliers'?supplierRows:p.p_kind==='audit'?auditRows:memberRows;
    const found=all.filter(row=>!p.p_search||Object.values(row).map(v=>typeof v==='object'?JSON.stringify(v):v).join(' ').toLowerCase().includes(p.p_search.toLowerCase())).filter(row=>!p.p_status||row.status===p.p_status);
    if(p.p_date_from&&p.p_date_to&&p.p_date_from>p.p_date_to){status=400;data={message:'INVALID_DATE_RANGE'};}else data={items:found.slice((p.p_page-1)*p.p_page_size,p.p_page*p.p_page_size),total:found.length};
    if(p.p_search==='OLD')await new Promise(r=>setTimeout(r,220));
   }else if(table==='create_supplier_safe_v1'){
    supplierAttempts.push(p);const prior=supplierOperations.get(p.p_idempotency_key);if(prior)data=prior;else{data={supplier:{id:'NEW',...p.p_payload}};supplierOperations.set(p.p_idempotency_key,data);if(failSupplier){failSupplier=false;status=500;data={message:'fixture timeout after supplier commit'};}}await new Promise(r=>setTimeout(r,80));
   }else if(table==='search_sales_bills_phase_9_2')data=saleRows.slice(0,2);
   else if(table==='get_sale_items_phase_9_2'){if(p.p_sale_id===saleId)await new Promise(r=>setTimeout(r,120));data=items.map(item=>({...item,product_name_snapshot:p.p_sale_id===secondId?'SECOND BILL ITEM':product.name}));}
   else if(table==='get_sale_receipt_phase_9_2')data={header:{...header,id:p.p_sale_id},items};
   else if(table==='void_sale_phase_9_2'){voids++;data={...header,status:'VOIDED'};await new Promise(r=>setTimeout(r,100));}
   else if(table==='get_sales_return_receipt_phase_9_2')data=p.p_return_id===returnId?{header:{return_no:'RET-AUDIT',sale_no:header.sale_no,created_at:header.created_at,refund_method:'CASH',refund_amount:95,reason:'สินค้าชำรุด'},items:[{...items[0],quantity:1,refund_amount:95}]}:null;
   else if(table==='get_sales_return_report_phase_9_2'){
    if(failReport){status=500;data={message:'fixture report failure'};}else data={summary:{return_count:1,refund_total:95,affected_sales:1},top_products:[{product_code:'<img src=x onerror="globalThis.__injected=1">',product_name:'<script>globalThis.__injected=1</script>',returned_quantity:1,refund_amount:95}],daily:[{return_date:'2026-12-17',return_count:1,refund_amount:95}]};
   }else if(table==='log_receipt_reprint_phase_9_2'){reprints++;data={};}
   else if(table==='apply_member_to_sale_by_lookup'){links++;data={member_no:'M-AUDIT',member_name:'สมาชิกทดสอบ',points_earned:1,points_balance:11};await new Promise(r=>setTimeout(r,80));}
   else if(table==='create_member'){registration++;data={member_no:'M-NEW'};await new Promise(r=>setTimeout(r,80));}
   else if(table==='find_product_by_barcode'){if(p.p_barcode==='OLD')await new Promise(r=>setTimeout(r,180));data=[{...product,product_code:p.p_barcode,name:p.p_barcode==='NEW'?'NEWEST PRODUCT':product.name}];}
   else if(table==='update_product_prices_safe_v1'){priceUpdates.push(p);data={...product,cost_price:p.p_cost_price,selling_price:p.p_selling_price};}
   else if(table==='tkn_v5271_upsert_sorting_sources')data={accepted:1};
   else if(table==='event_catalog_v1')data={events:[],branches:[branch],users:[],can_manage:true,can_assign:true,actor:{user_id:user.id,role:'owner'}};
   else if(['inventory_hub_queue_v1','inventory_adjustment_page_v1','inventory_transfer_page_v1'].includes(table))data={items:[],total:0,total_quantity:0};
   else handled=false;
  }else if(url.pathname.includes('/rest/v1/')){
   if(table==='branches')data=[branch,{...branch,id:'20000000-0000-4000-8000-000000000002',code:'BR002',name:'สาขาปลายทางทดสอบ'}];
   else if(table==='products')data=products;
   else if(table==='member_list')data=memberRows.slice(0,50);
   else if(table==='pos_receipt_header'){const no=url.searchParams.get('sale_no')?.replace(/^eq\./,'');data=no==='MISSING'?[]:[{...header,sale_no:no||header.sale_no}];}
   else if(table==='pos_receipt_items')data=items;
   else if(table==='sales')data=[header];
   else handled=false;
  }else handled=false;
  if(!handled)return route.fallback();
  if(!url.pathname.includes('/rpc/')&&!['GET','HEAD','OPTIONS'].includes(req.method()))unexpected.push({method:req.method(),table});
  return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)}).catch(()=>{});
 });
 const files=fs.readdirSync('.').filter(name=>name.endsWith('.html')).sort();
 const uri=file=>file+(file==='receipt.html'?'?sale_no=AUDIT-SALE':file==='phase-9-2-reprint-receipt.html'||file==='phase-9-2-void-bill.html'?'?sale_id='+saleId+'&sale_no=AUDIT-SALE':file==='sales-return-receipt.html'?'?return_id='+returnId:'');
 const goto=async file=>{await page.goto(base+'/'+uri(file));await page.waitForTimeout(160);};
 fs.mkdirSync('test-results/full-page-audit',{recursive:true});
 for(const width of process.argv.includes('--workflows-only')?[]:[320,768,1280]){
  await page.setViewportSize({width,height:900});
  for(const file of files){
   const before=errors.length;await goto(file);
   await page.evaluate(()=>document.fonts.ready);
   const bounds=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,title:document.title}));
   if(bounds.scroll>bounds.width+1){await page.screenshot({path:'test-results/full-page-audit/overflow-'+file+'-'+width+'.png',fullPage:true});throw Error('Page overflow '+file+' '+width+' '+JSON.stringify(bounds));}
   assert.equal(errors.length,before,'Page error '+file+' '+errors.slice(before).join(';'));
   assert.equal(await page.locator('#tknAuthErrorPanel:visible').count(),0,'Visible initialization failure '+file+' '+width);
   const actualPage=new URL(page.url()).pathname.split('/').pop();
   const redirects={'index.html':'dashboard.html','pos-box-sale.html':'pos.html','stock-putaway.html':'box-inspection.html','storage-locations.html':'box-inspection.html'};
   assert.equal(actualPage,redirects[file]||file,'Unexpected page redirect '+file);
   surfaces.push({page:file,width,status:'passed',actualPage});
  }
  console.log('PASS all '+files.length+' page layouts and startup scripts at '+width+' px');
 }
 await page.setViewportSize({width:1280,height:900});
 // Complete list searches must reach beyond the former response caps.
 for(const [file,searchId,search,expected] of [['sales-history.html','#search','Last %_,() sale','Last %_,() sale'],['suppliers.html','#search','Last %_,() supplier','Last %_,() supplier'],['audit-log.html','#searchInput','Last %_,() audit','Last %_,() audit']]){
  await goto(file);await page.locator('.tkn-record-pager').waitFor();await page.waitForFunction(()=>!document.querySelector('.tkn-record-pager [data-next]').disabled);
  await page.locator(searchId).fill(search);if(file==='suppliers.html')await page.locator('#searchBtn').click();
  await page.waitForFunction(expected=>document.querySelector('tbody')?.textContent.includes(expected),expected);
  assert.equal(await page.locator('tbody tr').count(),1);workflowChecks.push(file+' full literal search');
 }
 await goto('sales-history.html');await page.waitForFunction(()=>document.querySelector('#body')?.textContent.includes('คืนบางส่วน'));assert.match(await page.locator('#body').textContent(),/คืนบางส่วน/);
 await goto('suppliers.html');await page.locator('#supplierCode').fill('SUP-NEW');await page.locator('#supplierName').fill('ผู้จำหน่ายใหม่');await page.locator('#paymentTerms').fill('30');failSupplier=true;await page.locator('#supplierForm button').click();await page.waitForFunction(()=>document.querySelector('#formMessage').textContent.includes('ยังไม่ยืนยันผล'));const key=supplierAttempts.at(-1).p_idempotency_key;await page.reload();await page.locator('#supplierForm button').filter({hasText:'ตรวจผล'}).click();await page.waitForFunction(()=>document.querySelector('#formMessage').textContent.includes('เรียบร้อย'));assert.equal(supplierAttempts.length,2);assert.equal(supplierAttempts[1].p_idempotency_key,key);assert.equal(supplierOperations.size,1);workflowChecks.push('supplier uncertain write/reload/same-key retry');
 await goto('audit-log.html');await page.locator('.audit-detail-button').first().click();await page.locator('#auditDetailDialog[open]').waitFor();await page.keyboard.press('Escape');workflowChecks.push('audit detail dialog');
 await goto('members.html');await page.locator('#branch').selectOption(branch.id);await page.locator('#fullName').fill('สมาชิกทดสอบ');await page.locator('#phone').fill('0812345678');await page.locator('#memberForm button[type=submit]').dblclick();await page.waitForFunction(()=>document.querySelector('#formMsg').textContent.includes('สมัครสำเร็จ'));assert.equal(registration,1);workflowChecks.push('member registration');
 await goto('member-history.html');await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('1,005'));assert.equal(await page.locator('#body tr').count(),50);workflowChecks.push('member history paging');
 await goto('pos-member.html');await page.locator('#saleNo').fill('AUDIT-SALE');await page.locator('#phone').fill('0812345678');await page.locator('#applyBtn').dblclick();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('M-AUDIT'));assert.equal(links,1);assert.ok(!(await page.locator('#message').textContent()).includes('undefined'));workflowChecks.push('member sale link and correct point response');
 await goto('sales-return-report.html');await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('อัปเดต'));assert.equal(await page.locator('#topProducts img,#topProducts script').count(),0);assert.equal(await page.evaluate(()=>globalThis.__injected),undefined);failReport=true;await page.locator('#loadButton').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('fixture report failure'));assert.equal(await page.locator('#returnCount').textContent(),'0');failReport=false;workflowChecks.push('return report escapes fields and clears failed totals');
 await goto('receipt.html');await page.waitForFunction(()=>!document.querySelector('#printBtn').disabled);assert.match(await page.locator('#receiptArea').textContent(),/AUDIT-SALE/);await page.locator('#saleNo').fill('MISSING');assert.equal(await page.locator('#printBtn').isDisabled(),true);await page.locator('#loadBtn').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('ไม่พบเลขที่บิล'));assert.equal(await page.locator('#printBtn').isDisabled(),true);workflowChecks.push('receipt cannot print previous bill after input or failed load');
 await goto('phase-9-2-reprint-receipt.html');await page.waitForFunction(()=>!document.querySelector('#printButton').disabled);await page.locator('#printButton').click();await page.waitForFunction(()=>window.__auditPrints===1);assert.equal(reprints,1);assert.equal(await page.evaluate(()=>window.__auditPrints),1);workflowChecks.push('reprint renders and logs one browser-print request');
 await goto('sales-return-receipt.html');await page.waitForFunction(()=>!document.querySelector('#printButton').disabled);assert.match(await page.locator('#returnNo').textContent(),/RET-AUDIT/);await page.goto(base+'/sales-return-receipt.html?return_id=missing');await page.waitForFunction(()=>document.querySelector('#toolbarStatus').textContent.includes('ไม่พบใบคืน'));assert.equal(await page.locator('#printButton').isDisabled(),true);workflowChecks.push('return receipt valid/missing record and print guard');
 await goto('phase-9-2-bill-search.html');await page.locator('.view-bill').first().click();await page.locator('#billDialog[open]').waitFor();await page.locator('#closeDialog').click();await page.locator('.view-bill').nth(1).click();await page.waitForFunction(()=>document.querySelector('#dialogContent').textContent.includes('SECOND BILL ITEM'));await page.waitForTimeout(160);assert.ok(!(await page.locator('#dialogContent').textContent()).includes(product.name));await page.keyboard.press('Escape');workflowChecks.push('bill detail close/reopen rejects stale response');
 await goto('phase-9-2-void-bill.html');await page.waitForFunction(()=>!document.querySelector('#confirmButton').disabled);await page.locator('#reason').fill('abc');await page.locator('#confirmButton').click();assert.equal(voids,0);await page.locator('#reason').fill('ยกเลิกรายการทดสอบ');page.removeAllListeners('dialog');page.on('dialog',dialog=>dialog.accept());await page.locator('#confirmButton').dblclick();await page.waitForFunction(()=>document.querySelector('#statusMessage')?.textContent.includes('ยกเลิกบิลสำเร็จ'));assert.equal(voids,1);assert.equal(await page.locator('#confirmButton').isDisabled(),true);workflowChecks.push('void validation, confirmation and duplicate-click guard');
 for(const file of ['shopee-import.html','lazada-import.html']){
  await goto(file);const csv='tracking_number,sku_id,item_quantity,item_name,main_category,sub_category,cost_price,selling_price\nTRACK-1,AUDIT-SKU,2,สินค้า,Home,Kitchen,60,120\nTRACK-1,AUDIT-SKU,1,สินค้า,Home,Kitchen,60,120';
  await page.locator('#sourceFileInput').setInputFiles({name:'audit.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await page.waitForFunction(()=>document.querySelector('#cleanCount').textContent.trim()==='1');
  assert.match(await page.locator('#previewBody').textContent(),/3/);await page.locator('[data-select-sku="AUDIT-SKU"]').check();const before=priceUpdates.length;await page.locator('#updateSelectedBtn').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('อัปเดตราคาสำเร็จ'));assert.equal(priceUpdates.length,before+1);assert.equal(priceUpdates.at(-1).p_product_id,product.id);assert.equal(priceUpdates.at(-1).p_selling_price,120);assert.equal(priceUpdates.at(-1).p_name,undefined);
  await page.locator('#sourceFileInput').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from(csv.replaceAll('2,สินค้า','-1,สินค้า'))});await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('จำนวนสินค้าไม่ถูกต้อง'));workflowChecks.push(file+' CSV merge, price-only sync and invalid quantity');
 }
 const catalog=Match.index(products);assert.equal(Match.resolve(catalog,{sku_id:'SHARED'}).type,'ambiguous');assert.equal(Match.resolve(catalog,{sku_id:'SHARED',product_code:'SECOND'}).product.id,products[1].id);assert.equal(Match.resolve(catalog,{sku_id:'audit-sku'}).type,'missing');workflowChecks.push('marketplace ambiguous/case-sensitive identities');
 await goto('scanner.html');await page.locator('#barcodeInput').fill('OLD');await page.locator('#searchForm').dispatchEvent('submit');await page.locator('#barcodeInput').fill('NEW');await page.locator('#searchForm').dispatchEvent('submit');await page.waitForFunction(()=>document.querySelector('#productName')?.textContent==='NEWEST PRODUCT');await page.waitForTimeout(220);assert.equal(await page.locator('#productName').textContent(),'NEWEST PRODUCT');await page.evaluate(()=>startScanner());assert.equal(await page.locator('#startScanBtn').isDisabled(),false);workflowChecks.push('manual scanner latest result and camera-denied recovery');
 await goto('mobile-install.html');await page.evaluate(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=()=>Promise.resolve();event.userChoice=Promise.resolve({outcome:'accepted'});window.dispatchEvent(event);});await page.locator('#installBtn').click();await page.waitForFunction(()=>document.querySelector('#installStatus').textContent.includes('สำเร็จ'));workflowChecks.push('install prompt accepted path (simulated)');
 for(const width of [320,390,768,1024,1280]){
  await page.setViewportSize({width,height:900});
  for(const file of ['audit-log.html','phase-9-2-bill-search.html']){
   await goto(file);if(file==='audit-log.html')await page.locator('.audit-detail-button').first().click();else await page.locator('.view-bill').first().click();
   const selector=file==='audit-log.html'?'#auditDetailDialog':'#billDialog';await page.locator(selector+'[open]').waitFor();
   const bounds=await page.locator(selector).evaluate(node=>{const r=node.getBoundingClientRect();return {fits:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};});
   assert.equal(bounds.fits,true,file+' dialog '+width);await page.screenshot({path:'test-results/full-page-audit/'+file+'-'+width+'.png'});
  }
 }
 workflowChecks.push('audit and bill dialogs across five phone/tablet/desktop widths');
 currentAccess={...access,role:'staff',permissions:['pos.search_bill'],landing_page:'./phase-9-2-bill-search.html'};
 await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('tkn_access_context_shared_v4');});await goto('phase-9-2-bill-search.html');await page.locator('.view-bill').first().click();await page.waitForFunction(()=>document.querySelector('#dialogContent').textContent.includes('bill-item-list')||document.querySelector('#dialogContent').querySelector('li'));
 assert.equal(await page.locator('#voidButton').isVisible(),false);assert.equal(await page.locator('#returnButton').isEnabled(),false);workflowChecks.push('bill viewer cannot enable void/return through detail rendering');
 currentAccess=access;await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('tkn_access_context_shared_v4');});
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 page.removeListener('pageerror',errorListener);page.removeAllListeners('dialog');page.on('dialog',dialog=>dialog.dismiss());
 fs.writeFileSync('test-results/full-page-audit/results.json',JSON.stringify({status:'passed',pages:files.length,widths:[320,768,1280],surfaceChecks:surfaces.length,surfaces,workflowChecks,productionWrites:0,physicalPrinterTested:false,physicalCameraTested:false,browserErrors:errors},null,2));
 console.log('PASS '+workflowChecks.length+' additional page workflows; '+surfaces.length+' page/viewport cases; mocked printing/camera/install only');
}

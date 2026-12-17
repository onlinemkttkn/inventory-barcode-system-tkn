import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from './serve.mjs';
import { receivingFixture } from './test-receiving-file.mjs';
const server = createServer(); await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const user = {id:'10000000-0000-4000-8000-000000000001',email:'receiving@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const permissions = [...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const access = {user_id:user.id,email:user.email,role:'owner',full_name:'ผู้ตรวจทดสอบ',is_active:true,permissions};
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const session={access_token:b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture',refresh_token:'fixture',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user};
const item=(id,extra={})=>({id,batch_id:'B1',batch_code:'IMP-TEST',branch_code:'BR001',source:'JT',source_sku:'SKU-'+id,barcode:'SHARED',product_name:'สินค้าทดสอบ '+id,source_sheet:'สแกนไฟล์นี้!!',line_no:2,source_box:'ORIGIN1',expected_quantity:2,counted_quantity:0,stock_committed_quantity:0,unit_cost:10,selling_price:20,category_th:'ทั่วไป',subcategory_th:'ทั่วไป',category_status:'AUTO',validation_flags:[],item_status:'SORTING',...extra});
let items=[item('ONE'),item('TWO')], failScan=false, browser;
const scans=[],edits=[],imports=[],errors=[],unexpectedWrites=[];
try {
  fs.mkdirSync('test-results/receiving',{recursive:true});
  const libraries={};
  for(const [name,url] of Object.entries({supabase:'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js',xlsx:'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'})){
    const cache='test-results/receiving/'+name+'.js';
    if(!fs.existsSync(cache)){const response=await fetch(url);if(!response.ok)throw Error('Cannot load fixture dependency');fs.writeFileSync(cache,await response.text());}
    libraries[name]=fs.readFileSync(cache,'utf8');
  }
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
  await context.addInitScript(session=>{localStorage.setItem('sb-receiving-test-auth-token',JSON.stringify(session));},session);
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://receiving-test.supabase.co',publishableKey:'sb_publishable_receiving_fixture_12345'};"});
    if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:libraries.supabase});
    if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('/xlsx@'))return route.fulfill({contentType:'text/javascript',body:libraries.xlsx});
    if(['17890','17891'].includes(url.port))return route.fulfill({status:503,contentType:'application/json',body:'{}'});
    if(url.hostname!=='receiving-test.supabase.co'){
      if(url.hostname.endsWith('.supabase.co'))throw Error('Unexpected production connection');
      return route.continue();
    }
    let data=[];
    if(url.pathname.startsWith('/auth/'))data=url.pathname.endsWith('/user')?user:session;
    else if(url.pathname.includes('/rpc/')){
      const name=url.pathname.split('/').pop(),payload=request.postDataJSON();
      if(name==='current_access_context')data=access;
      else if(name==='tkn_public_app_settings')data={};
      else if(name==='tkn_v5281_begin_universal_batch'){imports.push({name,payload});data={batch_id:'B1',batch_code:'IMP-TEST'};}
      else if(name==='tkn_v5281_append_universal_items'){imports.push({name,payload});data={accepted:payload.p_items.length};}
      else if(name==='tkn_v5282_finalize_universal_batch_fast'){imports.push({name,payload});data={batch_code:'IMP-TEST',items:payload.p_expected_lines};}
      else if(name==='tkn_v542_receiving_source')data=items;
      else if(name==='tkn_v5281_register_receiving_scan'){
        scans.push(payload);if(failScan){failScan=false;return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'fixture write timeout'})});}
        const row=items.find(item=>item.id===payload.p_batch_item_id);assert.ok(row);row.counted_quantity++;row.item_status=row.counted_quantity===row.expected_quantity?'READY_TO_STORE':'SORTING';data={counted_quantity:row.counted_quantity,expected_quantity:row.expected_quantity,status:row.item_status};
      }else if(name==='tkn_v5281_resolve_receiving_exception'){
        edits.push(payload);const row=items.find(item=>item.id===payload.p_batch_item_id);Object.assign(row,{product_name:payload.p_product_name,unit_cost:payload.p_final_unit_cost,selling_price:payload.p_selling_price,counted_quantity:payload.p_counted_quantity,category_th:payload.p_category_th,subcategory_th:payload.p_subcategory_th,validation_flags:[],category_status:'APPROVED'});data={};
      }else if(!/^(get_|list_|find_|search_|current_|catalog_|export_)/.test(name)&&!/(_get_|_list_|_catalog|_status)/.test(name))unexpectedWrites.push(name);
    }else if(url.pathname.endsWith('/branches'))data=[{id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'ทดสอบ',is_active:true}];
    else if(url.pathname.endsWith('/categories'))data=[{code:'GENERAL',name:'ทั่วไป'}];
    else if(['POST','PUT','PATCH','DELETE'].includes(request.method()))unexpectedWrites.push(url.pathname);
    return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:JSON.stringify(data)});
  });
  await context.routeWebSocket(/receiving-test\.supabase\.co/,socket=>socket.close());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/universal-import.html');await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('พร้อมตรวจไฟล์'));
  await page.addScriptTag({content:libraries.xlsx});
  const encoded=await page.evaluate(sheets=>{const workbook=XLSX.utils.book_new();for(const sheet of sheets)XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(sheet.rows),sheet.name);return XLSX.write(workbook,{type:'base64',bookType:'xlsx'});},receivingFixture());
  await page.locator('#fileInput').setInputFiles({name:'W1-test (j&T).xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(encoded,'base64')});
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('ตรวจไฟล์แล้ว'));
  assert.equal(await page.locator('#sheetSelect').inputValue(),'สแกนไฟล์นี้!!');assert.equal(await page.locator('#lineCount').textContent(),'4');
  assert.equal(await page.locator('#costMode').inputValue(),'reference');assert.equal(await page.locator('#createBatchBtn').isDisabled(),true);
  assert.match(await page.locator('#previewBody tr').first().textContent(),/00001/);assert.match(await page.locator('#previewBody tr').first().textContent(),/รอต้นทุนจริง/);
  await page.locator('#excludeIncomplete').check();assert.equal(await page.locator('#lineCount').textContent(),'3');assert.equal(await page.locator('#createBatchBtn').isDisabled(),true);
  await page.locator('#confirmDuplicates').check();assert.equal(await page.locator('#createBatchBtn').isEnabled(),true);
  await page.locator('#costMode').selectOption('cost');await page.waitForFunction(()=>!document.querySelector('#costMode').disabled);assert.match(await page.locator('#previewBody tr').first().textContent(),/50.00/);
  await page.locator('#costMode').selectOption('ratio');await page.waitForFunction(()=>!document.querySelector('#costMode').disabled);await page.locator('#costRatio').fill('20');await page.locator('#costRatio').dispatchEvent('change');await page.waitForFunction(()=>!document.querySelector('#costMode').disabled);assert.match(await page.locator('#previewBody tr').first().textContent(),/10.00/);
  await page.locator('#previewFilter').selectOption('INCOMPLETE');assert.equal(await page.locator('#previewBody tr').count(),1);
  const downloadPromise=page.waitForEvent('download');await page.locator('#exportReviewBtn').click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),'receiving-review.csv');
  console.log('PASS XLSX worker, operative-sheet selection, source matching, cost modes, explicit incomplete/duplicate review and downloadable exceptions');
  let workbookReport=null;
  const workbookIndex=process.argv.indexOf('--workbook');
  if(workbookIndex>=0){
    await page.evaluate(()=>{window.__readTicks=0;window.__readClock=setInterval(()=>window.__readTicks++,20);});
    const started=Date.now();await page.locator('#fileInput').setInputFiles(process.argv[workbookIndex+1]);
    await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('ตรวจไฟล์แล้ว')&&!document.querySelector('#fileInput').disabled,null,{timeout:120000});
    workbookReport=await page.evaluate(()=>({sheet:document.getElementById('sheetSelect').value,rows:document.getElementById('lineCount').textContent,quantity:document.getElementById('qtyCount').textContent,summary:document.getElementById('validationSummary').textContent,workerHeartbeat:window.__readTicks}));
    assert.equal(workbookReport.rows,'4,719');assert.equal(workbookReport.quantity,'6,357');assert.ok(workbookReport.workerHeartbeat>5);assert.equal(await page.locator('#createBatchBtn').isDisabled(),true);
    await page.locator('#excludeIncomplete').check();workbookReport.completeRows=await page.locator('#lineCount').textContent();workbookReport.completeQuantity=await page.locator('#qtyCount').textContent();workbookReport.elapsedMs=Date.now()-started;
    console.log('PASS real workbook read-only: '+JSON.stringify(workbookReport));
  }
  assert.equal(imports.length,0);
  await page.locator('#fileInput').setInputFiles({name:'W1-fixture (j&T).xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(encoded,'base64')});
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('ตรวจไฟล์แล้ว')&&!document.querySelector('#fileInput').disabled);
  await page.locator('#excludeIncomplete').check();await page.locator('#confirmDuplicates').check();await page.locator('#createBatchBtn').click();await page.waitForURL('**/sort-pack-qr.html?import_batch=IMP-TEST');
  assert.equal(imports.length,3);const imported=imports.find(call=>call.name==='tkn_v5281_append_universal_items').payload.p_items;
  assert.equal(imported.length,3);assert.ok(imported.every(row=>row.source_sheet==='สแกนไฟล์นี้!!'&&row.unit_cost===null&&row.selling_price===null));assert.deepEqual(imported.map(row=>row.line_no),[2,4,5]);
  const finalized=imports.find(call=>call.name==='tkn_v5282_finalize_universal_batch_fast').payload;assert.equal(finalized.p_expected_quantity,4);assert.equal(finalized.p_expected_lines,3);
  console.log('PASS fixture-only batch payload preserves the selected sheet, reviewed duplicate, parked-row exclusion, original lines and reference-cost policy');
  await page.goto(base+'/sort-pack-qr.html');await page.locator('#tknReceiveLookup').waitFor();
  await page.locator('#tknReceiveLookup').fill('ORIGIN1');await page.locator('#tknReceiveFind').click();await page.waitForFunction(()=>document.querySelectorAll('#tknReceiveRows tbody tr[data-item]').length===2);
  await page.locator('#tknReceiveBarcode').fill('SHARED');await page.locator('#tknReceiveBarcode').press('Enter');await page.locator('#tknReceiveMatch[open]').waitFor();assert.equal(scans.length,0);
  await page.locator('[data-pick-receive="TWO"]').click();await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('1/2'));assert.equal(scans[0].p_batch_item_id,'TWO');
  await page.locator('#tknReceiveBarcode').fill('UNKNOWN');await page.locator('#tknReceiveBarcode').press('Enter');await page.locator('#tknReceiveMatch[open]').waitFor();await page.keyboard.press('Escape');assert.equal(scans.length,1);
  items[0].barcode='UNIQUE';
  await page.locator('#tknReceiveFind').click();await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('พบ 2'));
  await page.evaluate(()=>{const input=document.getElementById('tknReceiveBarcode');for(let i=0;i<3;i++){input.value='UNIQUE';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}});
  await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('นับครบแล้ว'));assert.equal(scans.length,3);assert.equal(items[0].counted_quantity,2);
  await page.evaluate(()=>window.__receivingRow=document.querySelector('#tknReceiveRows tr[data-item="ONE"]'));await page.locator('#tknReceiveFind').click();await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('พบ 2'));assert.equal(await page.evaluate(()=>window.__receivingRow===document.querySelector('#tknReceiveRows tr[data-item="ONE"]')),true);
  for(const width of [320,390,768,1024,1280]){
    await page.setViewportSize({width,height:900});await page.locator('[data-resolve="ONE"]').click();await page.locator('#tknReceiveEditor[open]').waitFor();
    const dimensions=await page.evaluate(()=>{const r=document.getElementById('tknReceiveEditor').getBoundingClientRect();return {fits:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,overflow:document.documentElement.scrollWidth>innerWidth+1};});assert.equal(dimensions.fits,true);assert.equal(dimensions.overflow,false);
    await page.screenshot({path:'test-results/receiving/editor-'+width+'.png'});await page.locator('[data-close-receive="tknReceiveEditor"]').first().click();
  }
  await page.locator('[data-resolve="ONE"]').click();await page.locator('#tknReceiveEditCost').fill('12');await page.locator('#tknReceiveEditPrice').fill('25');await page.locator('#tknReceiveEditSave').click();await page.waitForFunction(()=>!document.querySelector('#tknReceiveEditor').open);assert.equal(edits.length,1);assert.equal(edits[0].p_counted_quantity,2);assert.equal(edits[0].p_final_unit_cost,12);
  items[0].counted_quantity=0;items[0].item_status='SORTING';await page.locator('#tknReceiveFind').click();await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('พบ 2'));failScan=true;
  await page.locator('#tknReceiveBarcode').fill('UNIQUE');await page.locator('#tknReceiveBarcode').press('Enter');await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('fixture write timeout'));const afterFailure=scans.length;
  await page.locator('#tknReceiveBarcode').fill('UNIQUE');await page.locator('#tknReceiveBarcode').press('Enter');await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('ยอดล่าสุด'));assert.equal(scans.length,afterFailure);
  items=Array.from({length:57},(_,i)=>item('PAGE'+i,{product_name:i===56?'Last searchable item':'Page item '+i}));await page.locator('#tknReceiveFind').click();await page.waitForFunction(()=>document.querySelector('#tknReceiveMsg').textContent.includes('พบ 57'));assert.equal(await page.locator('#tknReceiveRows tr[data-item]').count(),50);
  await page.locator('#tknReceiveNext').click();assert.equal(await page.locator('#tknReceiveRows tr[data-item]').count(),7);await page.locator('#tknReceiveFilter').fill('Last searchable');assert.equal(await page.locator('#tknReceiveRows tr[data-item]').count(),1);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
  fs.writeFileSync('test-results/receiving/results.json',JSON.stringify({status:'passed',workbook:workbookReport,fixtureScans:scans.length,fixtureEdits:edits.length,widths:[320,390,768,1024,1280],browserErrors:errors,unexpectedWrites,productionStockChanges:0},null,2));
  console.log('PASS explicit ambiguous/unknown matching, scan queue and full-quantity guard, stable rows, single-form edit, mobile/tablet dialogs, timeout recovery gate and paginated local search');
}catch(error){console.error(error);process.exitCode=1;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}

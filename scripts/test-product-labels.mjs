import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';

const sandbox={};vm.runInNewContext(fs.readFileSync('js/tkn-product-pattern-v5-25-1.js','utf8'),sandbox);const pattern=sandbox.TKNProductPattern;
const db=new PGlite();
try{
 const sql=fs.readFileSync('sql/2026-08-05-unified-qr-sku-stock-v5.25.0.sql','utf8');
 await db.exec(sql.slice(sql.indexOf('create or replace function public.tkn_compact_cost_v5250'),sql.indexOf('create or replace function public.calculate_selling_price_v5250')));
 for(const input of [0,50,120.50,1.005,2.675,0.005,9.995,999.999,1e-7,1e21]){
  const expected=(await db.query('select public.tkn_compact_cost_v5250($1::numeric) as value',[String(input)])).rows[0].value;
  assert.equal(pattern.compactCost(input),expected,'hidden cost '+input);
  assert.equal(pattern.buildLotSku('TEST',input,'A'),'TEST-A'+expected);
 }
 assert.equal(pattern.costCode('CASE-A120.50-ab12'),'A120.50');
 assert.equal(pattern.productLabelData({product_code:'TEST-A50',cost_price:999,selling_price:0}).sku,'TEST-A50');
 console.log('PASS hidden-cost rounding matches PostgreSQL and persisted codes remain stable');
}finally{await db.close();}

const umd=fs.readFileSync('test-results/supabase-2.120.0.umd.js','utf8');
const user={id:'10000000-0000-4000-8000-000000000001',email:'labels@example.test',aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{provider:'email'}};
const permissions=[...new Set([...fs.readFileSync('sql/MASTER-3.3-LTS.sql','utf8').matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map(match=>match[1]))];
const access={user_id:user.id,email:user.email,role:'owner',is_active:true,permissions,branch_id:null};
const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture';
const session={access_token:token,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
const product={id:'40000000-0000-4000-8000-000000000001',product_code:'SKU-001-A120.50',barcode:'8850012345678',name:'สินค้าทดสอบภาษาไทย',label_name:'ฉลากทดสอบภาษาไทย',cost_price:120.5,selling_price:199,is_active:true};
const {CATEGORIES}=createRequire(import.meta.url)('../js/tkn-category-engine-v5-25-0.js');
const item={id:'label-test',sku:product.product_code,productId:product.id,name:product.name,labelName:product.label_name,quantity:2,unitCost:120.5,hasCost:true,sellingPrice:199,category:CATEGORIES[0],categoryConfirmed:true,status:'QUEUED',labelQueued:true};
const pack={step:4,lot:{id:'50000000-0000-4000-8000-000000000001',code:'TEST'},box:{code:'TKN-B-IT-A01',status:'DRAFT',zoneCode:'A',items:[item]},items:[item],labelQueue:[item],labelSettingsVersion:13};
const errors=[],writes=[],results=[];
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=(process.env.LABEL_TEST_URL||'http://127.0.0.1:'+server.address().port).replace(/\/$/,''),browser=await chromium.launch({headless:true});
fs.mkdirSync('test-results/product-labels',{recursive:true});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 await context.addInitScript(({session,pack})=>{localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session));localStorage.setItem('tkn_sort_pack_v5202',JSON.stringify(pack));window.print=()=>{window.__printCalls=(window.__printCalls||0)+1;};},{session,pack});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());let data=[];
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_label_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:umd});
  if(['17890','17891'].includes(url.port))return route.fulfill({status:503,body:'{}'});
  if(url.hostname!=='inventory-test.supabase.co')return route.continue();
  if(url.pathname.includes('/rpc/')){
   const name=url.pathname.split('/').pop();if(name==='current_access_context')data=access;else if(name==='catalog_products_page_v1')data={items:[product],total:1,page:1,page_size:50,summary:{total:1,active:1}};else if(name==='find_product_by_barcode')data=[product];
   else if(!/^(get_|list_|find_|search_|current_|catalog_|export_)/.test(name)&&!/(_get_|_list_|_recent_|_catalog|_status)/.test(name)&&!['tkn_public_app_settings','tkn_admin_get_system_settings'].includes(name))writes.push(name);
  }else if(url.pathname.startsWith('/auth/'))data=url.pathname.endsWith('/user')?user:session;
  else if(url.pathname.includes('product_management_list'))data=[product];
  else if(['POST','PUT','PATCH','DELETE'].includes(req.method()))writes.push(url.pathname);
  return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 async function makePdf(options={}){await page.emulateMedia({media:'print'});try{return await page.pdf({preferCSSPageSize:true,...options});}finally{await page.emulateMedia({media:'screen'});}}
 await page.goto(base+'/print-labels.html?code='+product.product_code);await page.locator('#printSheet [data-product-label]').waitFor();
 const settings={preset:'50x40',dpi:300,codeMode:'both',showName:true,showProductCode:true,showBarcodeText:true,showPrice:true,columns:1,gap:2};
 await page.evaluate(settings=>TKNPrintPlatform.saveProductSettings(settings),settings);
 await page.reload();await page.locator('#printSheet [data-product-label]').waitFor();
 const printSvg=await page.locator('#printSheet .tkn-product-artwork').evaluate(n=>n.outerHTML);
 const printed=await page.evaluate(()=>TKNProductLabel.sheetCanvas(document.querySelector('#printSheet')).toDataURL());
 const text=await page.locator('#printSheet').textContent();assert.equal((text.match(/SKU-001-A120\.50/g)||[]).length,1,'code caption appears once');assert.match(text,/199\.00/);assert.match(text,/ฉลากทดสอบภาษาไทย/);
 for(const media of ['screen','print']){await page.emulateMedia({media});const rect=await page.locator('#printSheet [data-product-label]').boundingBox();assert.ok(Math.abs(rect.width-50*96/25.4)<1);assert.ok(Math.abs(rect.height-40*96/25.4)<1);}
 const pdf=await makePdf({path:'test-results/product-labels/sample-50x40.pdf',printBackground:true});
 assert.equal([...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length,1,'single roll label must not add a blank PDF page');
 await page.locator('.copy-input').fill('2');await page.locator('.copy-input').dispatchEvent('change');await page.waitForFunction(()=>document.querySelectorAll('#printSheet [data-product-label]').length===2);
 const doublePdf=await makePdf();assert.equal([...doublePdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length,2,'two single-column labels use two pages');
 await page.locator('.copy-input').fill('1');await page.locator('.copy-input').dispatchEvent('change');await page.waitForFunction(()=>document.querySelectorAll('#printSheet [data-product-label]').length===1);
 await page.emulateMedia({media:'screen'});await page.locator('#printSheet').screenshot({path:'test-results/product-labels/print-page.png'});
 await page.evaluate(()=>{window.__savedQr=[window.QRCode,window.TKNQR];window.QRCode=null;window.TKNQR=null;});
 await page.locator('#printBtn').click();await page.waitForFunction(()=>document.querySelector('#actionMessage').textContent.includes('QR ยังไม่พร้อม'));
 assert.equal(await page.evaluate(()=>window.__printCalls||0),0,'failed QR must never call print');
 await page.evaluate(()=>{[window.QRCode,window.TKNQR]=window.__savedQr;delete window.__savedQr;});
 await page.goto(base+'/sort-pack-qr.html');await page.locator('#labelPreview [data-product-label]').first().waitFor();assert.equal(await page.locator('#labelPreview [data-product-label]').count(),2);
 const packSvg=await page.locator('#labelPreview .tkn-product-artwork').first().evaluate(n=>n.outerHTML);assert.equal(packSvg,printSvg,'packing uses the exact same label artwork');
 const packed=await page.evaluate(()=>{const source=document.querySelector('#labelPreview [data-product-label]');const host=document.createElement('div');host.append(TKNProductLabel.clone(source));return TKNProductLabel.sheetCanvas(host).toDataURL();});assert.equal(packed,printed,'packing PNG equals label-page PNG pixel for pixel');
 await page.locator('#labelPreview').screenshot({path:'test-results/product-labels/packing-page.png'});
 const packPdf=await makePdf();assert.equal([...packPdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length,2,'packing two single-column labels use two pages');
 const printSettings=page.locator('details').filter({has:page.locator('#labelColumns')});if(await printSettings.getAttribute('open')===null)await printSettings.locator('summary').click();
 await page.locator('#labelColumns').fill('2');await page.locator('#labelColumns').dispatchEvent('change');await page.waitForFunction(()=>document.querySelector('#labelPreview')?.style.getPropertyValue('--label-cols')==='2'&&document.querySelectorAll('#labelPreview [data-product-label]').length===2);
 const pairPdf=await makePdf();assert.equal([...pairPdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length,1,'packing two columns must share one page');
 await page.goto(base+'/products-admin.html');await page.locator('.code-download-btn').first().click();await page.locator('#tknCodePreview canvas').waitFor();
 assert.equal(new URL(await page.locator('[data-product-print]').getAttribute('href'),base).searchParams.get('code'),product.product_code);
 assert.equal(await page.locator('#tknCodePreview canvas').evaluate(n=>n.toDataURL()),printed,'product download is the same physical label');
 await page.locator('#tknCodePreview').screenshot({path:'test-results/product-labels/download-page.png'});
 const cases=await page.evaluate(async product=>{
  const rows=[];
  for(const mode of ['qr','barcode','both'])for(const showPrice of [false,true]){
   const p=await TKNProductLabel.create({...product,selling_price:0,qr_value:'WRONG',barcode_value:'WRONG'},{...TKNPrintPlatform.getProductSettings(),codeMode:mode,showPrice,showName:true});
   if(p.model.sku!==product.product_code)throw Error('identity changed');const text=p.element.textContent;if(showPrice&&!text.includes('฿0.00'))throw Error('zero price missing');if(!showPrice&&text.includes('฿'))throw Error('hidden sale price leaked');rows.push({mode,showPrice,width:p.toCanvas().width,height:p.toCanvas().height});
  }
  const bad={...product,product_code:'UNSUPPORTED-สินค้า-A50'};let failed=false;try{await TKNProductLabel.create(bad,{codeMode:'barcode'});}catch{failed=true;}if(!failed)throw Error('bad barcode must block print');await TKNProductLabel.create(bad,{codeMode:'qr'});
  return rows;
 },product);results.push(...cases);
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile label preview '+width);await page.locator('[data-product-print]').scrollIntoViewIfNeeded();assert.ok(await page.locator('[data-product-print]').isVisible());}
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 fs.writeFileSync('test-results/product-labels/report.json',JSON.stringify({status:'passed',exactArtworkAcrossPages:true,pixelIdenticalPng:true,physicalSize:[50,40],hiddenCost:'A120.50',results,errors,writes},null,2));
 console.log('PASS identical product/packing/print labels, physical PNG sizes, price visibility, zero prices, protected identities and invalid-code rejection');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

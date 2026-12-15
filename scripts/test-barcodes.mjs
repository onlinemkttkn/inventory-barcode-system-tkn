import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const sandbox={};vm.runInNewContext(fs.readFileSync('js/tkn-product-pattern-v5-25-1.js','utf8'),sandbox);
const pattern=sandbox.TKNProductPattern;
const labels=fs.readFileSync('js/print-labels-v5-30-4.js','utf8');
const labelContext={PATTERN:pattern};vm.runInNewContext(labels.slice(labels.indexOf('function getCanonicalSku('),labels.indexOf('function getLabelName(')),labelContext);
const packing=fs.readFileSync('js/sort-pack-qr-v5-31-9.js','utf8'),packingContext={PATTERN:pattern};
vm.runInNewContext(packing.slice(packing.indexOf('const skuWithHiddenCost ='),packing.indexOf('function conciseItemName(')),packingContext);
const cases=[
 {product_code:'00001234',barcode:'8850000000123',cost_price:50},
 {product_code:'MIC-001-A50',barcode:'MIC-001-A50',source_barcode:'8850012345678',cost_price:50},
 {product_code:'SKU-DEC-A120.50',barcode:'SKU-DEC-A120.50',cost_price:120.5},
 {product_code:'Case-Sku-Z9-ab12',barcode:'Case-Sku-Z9-ab12',cost_price:9},
 {product_code:'LONG-CATEGORY-ITEM-000000001-A123.45',barcode:'LONG-CATEGORY-ITEM-000000001-A123.45',cost_price:123.45},
];
for(const product of cases){
 const sku=product.product_code,qr='TKN-P-'+sku;
 assert.equal(pattern.barcodeValue(product),sku);assert.equal(pattern.qrValue(product),qr);
 assert.equal(labelContext.getBarcodeValue(product),sku);assert.equal(labelContext.getProductQrValue(product),qr);
 assert.equal(pattern.parseScan(qr).value,sku);assert.equal(pattern.parseScan(sku).value,sku);
 assert.equal(packingContext.ensureLotSku({sku,productId:'existing-product',hasCost:true,unitCost:999,costMaskLetter:'X'}),sku);
 assert.equal(pattern.barcodeValue({...product,cost_price:999}),sku,'Changing cost must not regenerate a persisted identity');
}
assert.equal(packingContext.ensureLotSku({sku:'DRAFT-A50',hasCost:true,unitCost:1.005,costMaskLetter:'B'}),'DRAFT-A1.01');
assert.equal(pattern.parseScan('TKN-B-IT-A01').kind,'BOX');
console.log('PASS shared product, label and packing identities preserve leading zeroes, case and persisted lot codes');
fs.mkdirSync('test-results',{recursive:true});
async function dependency(name,url){
 const file='test-results/'+name;if(!fs.existsSync(file)){
  const response=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error(name+' HTTP '+response.status);
  fs.writeFileSync(file,await response.text());
 }return file;
}
const barcodeScript=await dependency('JsBarcode-3.12.1.js','https://cdn.jsdelivr.net/npm/jsbarcode@3.12.1/dist/JsBarcode.all.min.js');
const decoderScript=await dependency('zxing-browser-0.2.1.js','https://unpkg.com/@zxing/browser@0.2.1/umd/zxing-browser.min.js');
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await chromium.launch({headless:true});const page=await browser.newPage();
 const appBase=(process.env.BARCODE_TEST_URL||`http://127.0.0.1:${server.address().port}`).replace(/\/$/,'');
 await page.goto(appBase+'/offline.html');
 await page.setContent(`<head><link rel="stylesheet" href="${appBase}/css/global-font.css"></head><body><h1>Barcode audit</h1><main id="samples"></main></body>`);
 for(const file of ['js/tkn-product-pattern-v5-25-1.js','js/vendor/tkn-qrcode-local-v5.16.4.js',barcodeScript,decoderScript,'js/tkn-unified-label-layout-v5-30-4.js','js/tkn-print-platform-v5-30-4.js','js/tkn-product-label.js','js/tkn-code-download-v5-31-30.js']){
  if(process.env.BARCODE_TEST_URL&&file.startsWith('js/')){
   const response=await fetch(appBase+'/'+file+'?audit=20261213');if(!response.ok)throw new Error(file+' HTTP '+response.status);
   await page.addScriptTag({content:await response.text()});
  }else await page.addScriptTag({path:path.resolve(file)});
 }
 const results=await page.evaluate(async products=>{
  const output=[];
  function crop(source,x,y,width,height){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;canvas.getContext('2d').drawImage(source,x,y,width,height,0,0,width,height);return canvas;}
  const qrReader=new ZXingBrowser.BrowserQRCodeReader(),barcodeReader=new ZXingBrowser.BrowserMultiFormatOneDReader();
  for(const configuration of [{dpi:300,sizeMode:'auto'},{dpi:203,sizeMode:'manual',qrMm:14,barcodeMm:6,fontPx:8},{dpi:300,sizeMode:'manual',qrMm:14,barcodeMm:6,fontPx:9},{dpi:600,sizeMode:'manual',qrMm:100,barcodeMm:60,fontPx:8}]){
  TKNPrintPlatform.saveProductSettings({dpi:configuration.dpi});TKNPrintPlatform.saveBoxSettings({dpi:configuration.dpi});TKNPrintPlatform.saveAppearanceSettings(configuration);
  for(const product of products){
   await TKNCodeDownload.openProduct({...product,name:product.product_code});
   const combined=document.querySelector('#tknCodePreview canvas');
   if(!combined)throw new Error(product.product_code+': '+document.querySelector('#tknCodePreview').textContent);
   const qr=crop(combined,...JSON.parse(combined.dataset.qrBounds)),barcode=crop(combined,...JSON.parse(combined.dataset.barcodeBounds));
   let qrValue,barcodeValue;
   try{qrValue=(await qrReader.decodeFromCanvas(qr)).getText();}catch(e){qrValue='DECODE_FAILED:'+e.constructor.name;}
   try{barcodeValue=(await barcodeReader.decodeFromCanvas(barcode)).getText();}catch(e){barcodeValue='DECODE_FAILED:'+e.constructor.name;}
   output.push({sku:product.product_code,configuration,qr:qrValue,barcode:barcodeValue,width:combined.width,height:combined.height,qrPixels:qr.width,barcodePixels:barcode.height});
   const saved=combined.cloneNode();saved.getContext('2d').drawImage(combined,0,0);saved.style.cssText='display:block;max-width:100%;height:auto;margin:16px 0';document.querySelector('#samples').append(saved);
   document.querySelector('#tknCodeDownloadDialog').close();
  }
  await TKNCodeDownload.openBox({box_code:'TKN-B-IT-A01',qr_payload:'TKN-B-IT-A01'});
  const boxCanvas=document.querySelector('#tknCodePreview canvas');
  output.push({box:'TKN-B-IT-A01',configuration,qr:(await qrReader.decodeFromCanvas(crop(boxCanvas,...JSON.parse(boxCanvas.dataset.qrBounds)))).getText(),barcode:(await barcodeReader.decodeFromCanvas(crop(boxCanvas,...JSON.parse(boxCanvas.dataset.barcodeBounds)))).getText()});
  const boxCopy=boxCanvas.cloneNode();boxCopy.getContext('2d').drawImage(boxCanvas,0,0);boxCopy.style.cssText='display:block;max-width:100%;height:auto;margin:16px 0';document.querySelector('#samples').append(boxCopy);
  document.querySelector('#tknCodeDownloadDialog').close();
  }return output;
 },cases);
 const fontChecks=await page.evaluate(async()=>{
  const original=CanvasRenderingContext2D.prototype.fillText,draws=[],output=[];
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){draws.push({text,font:this.font});return original.call(this,text,...args)};
  try{
   TKNPrintPlatform.saveProductSettings({preset:'label58',dpi:300});
   for(const fontPx of [8,12]){
    TKNPrintPlatform.saveAppearanceSettings({sizeMode:'manual',qrMm:10,barcodeMm:4,fontPx});draws.length=0;
    await TKNCodeDownload.openProduct({product_code:'AUDIT-001-A50',name:'Audit title'});
    output.push({fontPx,title:draws.find(row=>row.text==='Audit title')?.font,caption:draws.find(row=>row.text==='AUDIT-001-A50')?.font});document.querySelector('#tknCodeDownloadDialog').close();
   }
  }finally{CanvasRenderingContext2D.prototype.fillText=original;}return output;
 });
 assert.notEqual(fontChecks[0].title,fontChecks[1].title);assert.notEqual(fontChecks[0].caption,fontChecks[1].caption);
 await page.screenshot({path:'test-results/barcode-audit-samples.png',fullPage:true});
 console.log(JSON.stringify(results));
 for(const result of results){const expected=result.sku||result.box;assert.equal(result.barcode,expected);assert.equal(result.qr,result.sku?'TKN-P-'+expected:expected);}
 fs.writeFileSync('test-results/barcodes.json',JSON.stringify({status:'passed',base:appBase,productCases:cases.length,boxCases:1,configurations:4,decodedImages:results.length*2,results,fontChecks,physicalScannerTested:false},null,2));
 console.log(`PASS ${results.length*2} generated QR/Code128 images decode to the expected product/box identities`);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}

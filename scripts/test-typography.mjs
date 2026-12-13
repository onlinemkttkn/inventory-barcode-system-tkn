import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
let browser;
try{
 browser=await chromium.launch({headless:true});const page=await browser.newPage();
 await page.goto(base+'/offline.html');
 await page.setContent(`<html><head><link rel="stylesheet" href="${base}/css/global-font.css"><link rel="stylesheet" href="${base}/css/tkn-unified-label-layout-v5-30-4.css"></head><body class="tkn-print-layout"><section id="preview"><div id="label" class="tkn-label-product"><div class="tkn-label-sku">TKN-CATEGORY-1234-A50</div><div class="tkn-label-name">สินค้าทดสอบ ฟอนต์ภาษาไทย</div></div></section></body></html>`);
 await page.addScriptTag({url:base+'/js/tkn-unified-label-layout-v5-30-4.js'});
 const loaded=await page.evaluate(async()=>{
  const counts=await Promise.all([400,500,600,700,800].map(async weight=>(await document.fonts.load(`${weight} 16px Sarabun`,'ภาษาไทย ABC 123')).filter(face=>face.status==='loaded').length));
  counts.push((await document.fonts.load('italic 400 16px Sarabun','ภาษาไทย ABC')).filter(face=>face.status==='loaded').length);
  return counts;
 });assert.ok(loaded.every(count=>count>0),'All bundled Sarabun faces must load from the local app');
 const profile=await page.evaluate(()=>{const p=TKNLabelLayout.productProfile({preset:'50x40'});TKNLabelLayout.applyProductVars(document.querySelector('#preview'),p);return p;});
 async function label(){return page.evaluate(()=>{
  const node=document.querySelector('#label'),sku=node.querySelector('.tkn-label-sku'),box=node.getBoundingClientRect();
  return{width:box.width,height:box.height,font:getComputedStyle(sku).fontFamily,fontSize:parseFloat(getComputedStyle(sku).fontSize),fits:sku.scrollWidth<=sku.clientWidth+1};
 });}
 const screen=await label();await page.emulateMedia({media:'print'});const print=await label();
 for(const current of [screen,print]){
  assert.ok(Math.abs(current.width-50*96/25.4)<1);assert.ok(Math.abs(current.height-40*96/25.4)<1);
  assert.match(current.font,/Sarabun/);assert.equal(current.fontSize,profile.nameFont);assert.equal(current.fits,true);
 }
 console.log('PASS all six local Sarabun faces and unchanged physical label dimensions/font sizes on screen and in print');
 const grid=await page.evaluate(()=>{
  document.body.innerHTML='<section id="printSheet">'+Array.from({length:4},()=>'<article class="tkn-label-product"><b class="tkn-label-sku">SKU-001</b><span class="tkn-label-name">สินค้า</span></article>').join('')+'</section>';
  const sheet=document.querySelector('#printSheet');sheet.style.setProperty('--label-columns','2');sheet.style.setProperty('--label-gap','3mm');
  TKNLabelLayout.applyProductVars(sheet,TKNLabelLayout.productProfile({preset:'50x40',appearance:{sizeMode:'manual',qrMm:10,barcodeMm:4,fontPx:9}}));
  const boxes=[...sheet.children].map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}});
  return {boxes,font:getComputedStyle(sheet.querySelector('.tkn-label-sku')).fontSize};
 });
 assert.equal(grid.font,'9px');assert.ok(Math.abs(grid.boxes[1].x-grid.boxes[0].x-53*96/25.4)<1);
 assert.ok(Math.abs(grid.boxes[2].y-grid.boxes[0].y-43*96/25.4)<1);
 console.log('PASS print media honors adjustable fonts, two physical columns and the configured 3 mm gap');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}

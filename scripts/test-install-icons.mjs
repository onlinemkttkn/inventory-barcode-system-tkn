import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/`;
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();const page=await context.newPage();
 for(const file of ['.env','.git/config','scripts/serve.mjs'])assert.equal((await page.request.get(base+file)).status(),403);
 await page.goto(base+'offline.html');
 console.log('CHECK install test page loaded');
 await page.evaluate(()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Service worker ready timeout')),20000))]));await page.reload();
 console.log('CHECK install test service worker ready');
 await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
 await page.evaluate(async version=>{
  localStorage.setItem('icon-upgrade-sentinel','preserve');
  const cache=await caches.open('tkn-static-'+version);
  for(const size of [180,192,512]){
   const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#dc0000';ctx.fillRect(0,0,size,size);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   await cache.put(new URL(`assets/icons/tkn-app-${size}.png`,location.href),new Response(blob,{headers:{'Content-Type':'image/png'}}));
  }
 },manifest.version);
 console.log('CHECK legacy icon cache seeded');
 const session=await context.newCDPSession(page);
 let manifestTimer;
 const nativeManifest=await Promise.race([session.send('Page.getAppManifest'),new Promise((_,reject)=>{manifestTimer=setTimeout(()=>reject(new Error('Browser manifest timeout')),20000);})]).finally(()=>clearTimeout(manifestTimer));
 console.log('CHECK browser install manifest loaded');
 assert.equal(nativeManifest.errors.filter(error=>error.critical).length,0);
 const parsed=JSON.parse(nativeManifest.data);
 assert.deepEqual(parsed.icons,manifest.icons,'Browser install metadata must use the published icons');
 const results=[];
 for(const icon of manifest.icons){
  const file=path.resolve(new URL(icon.src,'https://test.invalid/').pathname.slice(1));
  const source=fs.readFileSync(file);
  for(const phase of ['legacy-cache','stale-current-icon']){
  if(phase==='stale-current-icon')await page.evaluate(async({src,version})=>{
   const canvas=document.createElement('canvas');canvas.width=192;canvas.height=192;const ctx=canvas.getContext('2d');ctx.fillStyle='#dc0000';ctx.fillRect(0,0,192,192);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   await(await caches.open('tkn-static-'+version)).put(new URL(src,location.href),new Response(blob,{headers:{'Content-Type':'image/png'}}));
  },{src:icon.src,version:manifest.version});
  const url=new URL(icon.src,base);url.searchParams.set('install-regression',phase);
  const result=await page.evaluate(async({url,data})=>{
   async function pixels(src){const image=new Image();image.src=src;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const bytes=ctx.getImageData(0,0,image.width,image.height).data;const hash=await crypto.subtle.digest('SHA-256',bytes);return {width:image.width,height:image.height,hash:[...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('')};}
   return {actual:await pixels(url),expected:await pixels(data)};
  },{url:url.href,data:'data:image/png;base64,'+source.toString('base64')});
  assert.deepEqual(result.actual,result.expected,'A legacy cached icon must not replace the new installer icon');
  results.push({src:icon.src,phase,...result.actual});
  }
 }
 assert.equal(await page.evaluate(()=>localStorage.getItem('icon-upgrade-sentinel')),'preserve');
 await context.setOffline(true);
 for(const icon of manifest.icons){const response=await page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();return {width:image.width,height:image.height};},new URL(icon.src,base).href);assert.equal(response.width,Number(icon.sizes.split('x')[0]));}
 const report={status:'passed',version:manifest.version,browser:browser.version(),nativeManifest:true,legacyIconCacheSeeded:true,userStoragePreserved:true,offlineIcons:true,icons:results};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/install-icons.json',JSON.stringify(report,null,2));
 console.log('PASS browser install manifest, legacy icon-cache upgrade, preserved user storage and offline icons');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

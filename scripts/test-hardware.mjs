import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
for(const file of ['js/tkn-hardware-client.js']){
 const saved=new Map(),sessionSaved=new Map(),requests=[];
 let ready=false,secure=true,fallback=false;
 const storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)};
 const sessionStorage={getItem:key=>sessionSaved.get(key)||null,setItem:(key,value)=>sessionSaved.set(key,value),removeItem:key=>sessionSaved.delete(key)};
 const window={dispatchEvent(){}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{window,localStorage:storage,sessionStorage,CustomEvent:class{},URL,AbortController,setTimeout,clearTimeout,btoa:value=>Buffer.from(value,'binary').toString('base64'),fetch:async(url,options)=>{
  requests.push({url,method:options.method,headers:options.headers,body:options.body});
  if(options.method==='POST')assert.ok(['/drawer','/print/raw'].some(route=>url.endsWith(route)),'Browser commands must use a supported hardware service route');
  const data=url.includes('17890')?{ok:true,service:'tkn-hardware-service',token_required:secure,printer_ready:ready,printer_error:ready?'':'ERROR',queued_jobs:4}:{ok:fallback,service:'tkn-rongta-bridge',token_required:true,printer_ready:ready};
  return {ok:true,json:async()=>data};
 }});
 const api=window.TKNHardware;
 const health=await api.status();assert.equal(health.ok,true);assert.equal(health.printer_ready,false);assert.equal(health.selected,'SERVICE');
 await assert.rejects(api.printRaw('VEtO'),error=>error.code==='HARDWARE_PAIRING_REQUIRED');
 api.setSessionToken('a'.repeat(64));secure=false;
 await assert.rejects(api.printRaw('VEtO'),error=>error.code==='HARDWARE_UPDATE_REQUIRED');secure=true;
 await assert.rejects(api.printRaw('VEtO'),error=>error.code==='PRINTER_NOT_READY');
 await assert.rejects(api.openDrawer(),error=>error.code==='PRINTER_NOT_READY');
 assert.equal(requests.some(r=>r.method==='POST'),false,'Known printer error must not enqueue work or try another transport');
 ready=true;await api.printRaw('VEtO');assert.equal(requests.filter(r=>r.method==='POST').length,1);
 assert.equal(requests.find(r=>r.method==='POST').headers['X-TKN-Hardware-Token'],'a'.repeat(64));
 assert.ok(requests.filter(r=>r.url.endsWith('/health')).every(r=>!r.headers['X-TKN-Hardware-Token']));
 for(const paper_width_mm of [58,80]){
  await api.testPrinter({paper_width_mm,cut:paper_width_mm===80});
  const request=requests.at(-1),body=JSON.parse(request.body),raw=Buffer.from(body.data_base64,'base64').toString('binary');
  assert.ok(request.url.endsWith('/print/raw'));assert.equal(body.paper_width_mm,paper_width_mm);
  assert.equal(body.job_name,'TKN PRINTER TEST');assert.ok(raw.includes('TKN PRINTER TEST'));assert.ok(raw.includes('Paper: '+paper_width_mm+' mm'));
  assert.equal(raw.endsWith('\x1d\x56\x00'),paper_width_mm===80,'Honor the cut option');
  assert.equal(request.headers['X-TKN-Hardware-Token'],'a'.repeat(64));
 }
 ready=false;const beforeNotReady=requests.filter(r=>r.method==='POST').length;
 await assert.rejects(api.testPrinter(),error=>error.code==='PRINTER_NOT_READY');assert.equal(requests.filter(r=>r.method==='POST').length,beforeNotReady);ready=true;
 console.log('PASS test-printer button uses the supported RAW route with 58/80 mm output, optional cut, pairing and readiness checks');
 api.saveSettings({mode:'SERVICE',service_url:'https://audit.invalid'});await assert.rejects(api.printers(),/localhost/);
 api.saveSettings({mode:'AUTO'});secure=false;fallback=true;assert.equal((await api.status()).selected,'POWERSHELL');
 api.saveSettings({mode:'POWERSHELL'});assert.equal((await api.status()).selected,'POWERSHELL');
 api.saveSettings({mode:'BROWSER'});assert.equal((await api.status()).selected,'BROWSER');
 api.setSessionToken('');assert.equal(api.getSessionToken(),'');
 const secondWindow={dispatchEvent(){}};
 const otherSession=new Map([['tkn_hardware_token_v1','b'.repeat(64)]]);
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{window:secondWindow,localStorage:storage,sessionStorage:{getItem:key=>otherSession.get(key)||null,setItem:(key,value)=>otherSession.set(key,value),removeItem:key=>otherSession.delete(key)},CustomEvent:class{},URL,AbortController,setTimeout,clearTimeout});
 assert.equal(secondWindow.TKNHardware.getSessionToken(),'','A stale session token must not restore an unpaired browser');
 api.setSessionToken('c'.repeat(64));assert.equal(secondWindow.TKNHardware.getSessionToken(),'c'.repeat(64));
 api.setSessionToken('');assert.equal(secondWindow.TKNHardware.getSessionToken(),'','Unpairing must take effect in existing tabs');
 const privateWindow={dispatchEvent(){}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{window:privateWindow,localStorage:{getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');},removeItem(){throw new Error('blocked');}},sessionStorage,CustomEvent:class{},URL,AbortController,setTimeout,clearTimeout});
 privateWindow.TKNHardware.setSessionToken('d'.repeat(64));assert.equal(privateWindow.TKNHardware.getSessionToken(),'d'.repeat(64));
 privateWindow.TKNHardware.setSessionToken('');assert.equal(privateWindow.TKNHardware.getSessionToken(),'');
 console.log('PASS '+file+' requires secure pairing, uses loopback only, keeps health anonymous and prevents queueing on a known printer error');
}

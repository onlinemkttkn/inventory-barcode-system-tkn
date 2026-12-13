import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
for(const file of ['js/tkn-hardware-client.js','tkn-hardware-client.js']){
 const saved=new Map(),requests=[];
 let ready=false;
 const storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
 const window={dispatchEvent(){}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{window,localStorage:storage,sessionStorage:storage,CustomEvent:class{},AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
  requests.push({url,method:options.method});
  const data=url.includes('17890')?{ok:true,service:'tkn-hardware-service',printer_ready:ready,printer_error:ready?'':'ERROR',queued_jobs:4}:{ok:true,service:'tkn-rongta-bridge'};
  return {ok:true,json:async()=>data};
 }});
 const api=window.TKNHardware;
 const health=await api.status();assert.equal(health.ok,true);assert.equal(health.printer_ready,false);assert.equal(health.selected,'SERVICE');
 await assert.rejects(api.printRaw('VEtO'),error=>error.code==='PRINTER_NOT_READY');
 await assert.rejects(api.openDrawer(),error=>error.code==='PRINTER_NOT_READY');
 assert.equal(requests.some(r=>r.method==='POST'),false,'Known printer error must not enqueue work or try another transport');
 ready=true;await api.printRaw('VEtO');assert.equal(requests.filter(r=>r.method==='POST').length,1);
 api.saveSettings({mode:'POWERSHELL'});assert.equal((await api.status()).selected,'POWERSHELL');
 api.saveSettings({mode:'BROWSER'});assert.equal((await api.status()).selected,'BROWSER');
 console.log('PASS '+file+' distinguishes connection/printer readiness and prevents queueing on a known printer error');
}

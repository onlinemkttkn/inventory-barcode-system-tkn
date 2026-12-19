import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chromium} from 'playwright';

// A write during an unfinished refresh must produce one trailing read.
const timers=new Map(),intervals=new Map(),events={},documentEvents={};let serial=0,reads=0,resolveRead,removed=0;const watched=[];
const indicator={dataset:{}},status={textContent:''};
const context={console,navigator:{onLine:true},document:{hidden:false,getElementById:id=>id==='realtimeIndicator'?indicator:status,addEventListener:(name,fn)=>documentEvents[name]=fn},
 setTimeout:(fn,delay)=>{const id=++serial;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),setInterval:(fn,delay)=>{const id=++serial;intervals.set(id,{fn,delay});return id;},clearInterval:id=>intervals.delete(id),
 addEventListener:(name,fn)=>events[name]=fn,
 TKNDashboardRange:{getData:()=>null,isLoading:()=>false,reload:options=>{assert.equal(options.quiet,true);reads++;return reads===1?new Promise(resolve=>resolveRead=resolve):Promise.resolve(true);}},
 supabaseClient:{removeChannel:()=>removed++,channel:()=>{const builder={on:(name,filter,fn)=>{watched.push({name,filter,fn});return builder;},subscribe:fn=>{fn('SUBSCRIBED');return builder;}};return builder;}}};
context.window=context;vm.runInNewContext(fs.readFileSync('js/dashboard-realtime.js','utf8'),context);
function flush(){const entry=[...timers].find(([,value])=>value.delay===120);assert.ok(entry,'Expected a queued refresh');timers.delete(entry[0]);return entry[1].fn();}
assert.equal(timers.size,0,'The first dashboard load owns the initial read');watched[0].fn();const first=flush();await Promise.resolve();assert.equal(reads,1);for(let i=0;i<20;i++)watched[0].fn();assert.equal(timers.size,0);resolveRead(true);await first;assert.equal(timers.size,1);await flush();assert.equal(reads,2);assert.equal(new Set(watched.map(w=>w.filter.table)).size,watched.length);assert.equal([...intervals.values()][0].delay,30000);
context.document.hidden=true;watched[0].fn();await flush();assert.equal(reads,2);context.document.hidden=false;documentEvents.visibilitychange();await flush();assert.equal(reads,3);
context.TKNDashboardRange.getData=()=>({});events.online();await flush();assert.equal(reads,4,'Reconnect refreshes existing dashboard data');events.beforeunload();assert.equal(timers.size,0);assert.equal(intervals.size,0);assert.equal(removed,2);
console.log('PASS realtime burst coalescing, trailing refresh, visibility recovery, unchanged polling fallback and cleanup');

let browser;
try{
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.setContent('<main><div id="rows"></div></main>');await page.addScriptTag({path:'js/tkn-live-ui.js'});
 const result=await page.evaluate(()=>{
  const ui=window.TKNLiveUI,root=document.getElementById('rows'),row=(key,name)=>`<section data-live-key="${key}"><b>${name}</b><input data-quantity="${key}" type="text" value="1"><button type="button">เพิ่ม</button></section>`;
  const initial=row('a','สินค้า A')+row('b','สินค้า B');ui.html(root,initial,{scope:'event-a'});
  const a=root.children[0],b=root.children[1],input=a.querySelector('input'),button=a.querySelector('button');let clicks=0;button.onclick=()=>clicks++;input.focus();input.value='7';input.setSelectionRange(1,1);
  const observer=new MutationObserver(()=>{});observer.observe(root,{childList:true,subtree:true,attributes:true,characterData:true});ui.html(root,initial,{scope:'event-a'});const unchangedMutations=observer.takeRecords().length;
  ui.html(root,row('b','สินค้า B ราคาใหม่')+row('a','สินค้า A'),{scope:'event-a'});button.click();
  const preserved={sameA:root.children[1]===a,sameB:root.children[0]===b,sameInput:a.querySelector('input')===input,value:input.value,focus:document.activeElement===input,selection:input.selectionStart,updated:b.querySelector('b').textContent,clicks,unchangedMutations};
  ui.html(root,row('a','สินค้า A'),{scope:'event-b'});const switched=root.querySelector('input');preserved.scopeReset=switched!==input&&switched.value==='1';switched.focus();switched.value='11';ui.html(root,row('a','สินค้า A'),{scope:'event-b',preserveDrafts:false});preserved.rejectedQuantityRestored=switched.value==='1';
  const label=document.createElement('strong');ui.text(label,20);const textNode=label.firstChild;ui.text(label,20);preserved.sameTextNode=label.firstChild===textNode;return preserved;
 });
 assert.deepEqual(result,{sameA:true,sameB:true,sameInput:true,value:'7',focus:true,selection:1,updated:'สินค้า B ราคาใหม่',clicks:1,unchangedMutations:0,scopeReset:true,rejectedQuantityRestored:true,sameTextNode:true});
 console.log('PASS unchanged DOM has zero mutations; changed rows keep identity, event handlers, input drafts, focus and selection; changing Event clears drafts');
}finally{await browser?.close();}

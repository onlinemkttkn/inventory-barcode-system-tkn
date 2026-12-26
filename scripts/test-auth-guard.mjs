import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source=fs.readFileSync('js/auth-guard.js','utf8');
const session=id=>({user:{id},access_token:'session-'+id});
const access=(id,extra={})=>({user_id:id,is_active:true,role:'cashier',permissions:['pos.use'],...extra});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const saved=new Map(),requests=[],events=[],redirects=[];let current=session('a'),signOuts=0;
 const storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)};
 const client={auth:{getSession:async()=>({data:{session:current}}),signOut:async()=>{signOuts++;current=null;}},rpc:()=>new Promise(resolve=>requests.push(resolve))};
 const window={supabaseClient:client,dispatchEvent:event=>events.push(event),TKN_SUPABASE_CONFIG:{url:'https://guard-test.supabase.co',publishableKey:'sb_publishable_guard_fixture_12345'}};
 vm.runInNewContext(fs.readFileSync('js/supabase-config.js','utf8'),{window,URL,atob,AbortSignal});
 vm.runInNewContext(source,{window,document:{body:null},sessionStorage:storage,location:{pathname:'/pos.html',search:'',replace:url=>redirects.push(url)},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},console,setTimeout,clearTimeout});
 return {guard:window.TKNAuthGuard,requests,events,redirects,switchTo:id=>current=id?session(id):null,signOuts:()=>signOuts};
}
const options=id=>({session:session(id),suppressLoading:true,redirect:false});
async function pending(f,id='a',extra={}){const promise=f.guard.requireAccess('pos.use',{...options(id),...extra});promise.catch(()=>{});await tick();return {promise};}

{
 const f=fixture(),a=f.guard.requireAccess('pos.use',options('a')),b=f.guard.requireAccess('pos.use',options('a'));await tick();assert.equal(f.requests.length,1);f.requests[0]({data:access('a')});await Promise.all([a,b]);assert.equal(f.guard.getCachedAccess({userId:'a'}).user_id,'a');await f.guard.requireAccess('pos.use',options('a'));assert.equal(f.requests.length,1);
 console.log('PASS identical pending access checks share a request and verified access uses its short-lived cache');
}
{
 const f=fixture(),a=await pending(f);f.switchTo('b');const b=await pending(f,'b');assert.equal(f.requests.length,2,'Different accounts must never share an unfinished access response');f.requests[1]({data:access('b')});await b.promise;f.requests[0]({data:access('a')});await assert.rejects(a.promise,error=>error.code==='ACCESS_SESSION_CHANGED');assert.equal(f.guard.getCachedAccess().user_id,'b');assert.equal(f.events.filter(event=>event.type==='tkn:access-ready').length,1);
 console.log('PASS switching accounts during a pending access request cannot overwrite the current account');
}
{
 const f=fixture(),p=await pending(f);f.requests[0]({data:access('b',{is_active:false})});await assert.rejects(p.promise,error=>error.code==='ACCESS_CONTEXT_INVALID');assert.equal(f.signOuts(),0);assert.equal(f.guard.getCachedAccess(),null);assert.deepEqual(f.redirects,[]);
 console.log('PASS a mismatched access identity cannot be cached or sign out the current account');
}
{
 const f=fixture(),old=await pending(f),fresh=await pending(f,'a',{forceRefresh:true});assert.equal(f.requests.length,2,'Forced checks must bypass an older pending read');f.requests[1]({data:access('a',{role:'staff'})});await fresh.promise;f.requests[0]({data:access('a',{role:'owner'})});await assert.rejects(old.promise,error=>error.code==='ACCESS_SESSION_CHANGED');assert.equal(f.guard.getCachedAccess().role,'staff');
 console.log('PASS a forced refresh supersedes an older pending read and preserves the latest permissions');
}
{
 const f=fixture(),p=await pending(f);f.guard.clearAccessCache();const retry=await pending(f);assert.equal(f.requests.length,2,'Clearing access must also bypass a pending shared SDK request');f.requests[1]({data:access('a',{role:'staff'})});await retry.promise;f.requests[0]({data:access('a',{role:'owner'})});await assert.rejects(p.promise,error=>error.code==='ACCESS_SESSION_CHANGED');assert.equal(f.guard.getCachedAccess().role,'staff');
 console.log('PASS clearing access invalidates pending responses and permits a fresh retry');
}
{
 const f=fixture(),p=await pending(f);f.switchTo('b');f.requests[0]({data:access('a',{is_active:false})});await assert.rejects(p.promise,error=>error.code==='ACCESS_SESSION_CHANGED');assert.equal(f.signOuts(),0);assert.deepEqual(f.redirects,[]);
 console.log('PASS an inactive response from a previous account cannot log out a replacement session');
}
{
 const f=fixture(),p=await pending(f);f.requests[0]({data:access('a')});await p.promise;f.switchTo('b');await assert.rejects(f.guard.requireAccess('pos.use',options('a')),error=>error.code==='ACCESS_SESSION_CHANGED');
 console.log('PASS even cached access must match the authenticated account');
}
{
 const f=fixture(),p=await pending(f);f.requests[0]({data:access('a',{is_active:false})});await assert.rejects(p.promise,error=>error.code==='ACCOUNT_INACTIVE');assert.equal(f.signOuts(),1);assert.equal(f.guard.getCachedAccess(),null);assert.equal(f.redirects.length,1);
 console.log('PASS the current inactive account is still signed out and redirected');
}

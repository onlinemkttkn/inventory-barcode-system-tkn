import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {createServer} from './serve.mjs';
import {createEmployeeHandler} from '../supabase/functions/admin-employee-account/handler.mjs';

const owner={id:'10000000-0000-4000-8000-000000000001',email:'owner@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{}};
const branch={id:'20000000-0000-4000-8000-000000000001',code:'BR001',name:'สาขาทดสอบ',is_active:true};
const roles=['owner','admin','cashier','staff','event_cashier'].map(code=>({id:code,code,name_th:code==='event_cashier'?'พนักงาน Event เท่านั้น':code,is_active:true}));
const accounts=new Map(),calls=[],errors=[],authCalls=[];
let actorRole='owner',failSave=false,failDelete=false,failNextList=false;
const permissions=['dashboard.view','user.manage','permission.manage','inventory.view','pos.use','pos.sell'];
function reset(){accounts.clear();accounts.set(owner.id,{...owner,user_id:owner.id,role_code:'owner',full_name:'เจ้าของทดสอบ',is_active:true});calls.length=0;authCalls.length=0;actorRole='owner';failSave=false;failDelete=false;}
const ok=data=>({data,error:null}),bad=message=>({data:null,error:{message}});
async function rpc(name,p={}){
 calls.push({name,p});
 if(name==='current_access_context')return ok({user_id:owner.id,email:owner.email,full_name:'เจ้าของทดสอบ',role:actorRole,is_active:true,permissions:actorRole==='staff'?['pos.use']:permissions});
 if(name==='admin_access_control_catalog')return ok({roles,permissions:[],role_permissions:[],branches:[branch]});
 if(name==='admin_list_users'){if(failNextList){failNextList=false;return bad('Simulated list refresh failure');}return ok([...accounts.values()].filter(row=>!row.archived));}
 const row=accounts.get(p.p_user_id);
 if(name==='admin_employee_target_v1'){
  if(!row)return bad('USER_NOT_FOUND');
  if(actorRole!=='owner'&&['owner','admin'].includes(row.role_code))return bad('OWNER_REQUIRED');
  if(p.p_action==='delete'&&row.user_id===owner.id)return bad('CANNOT_DELETE_SELF');
  return ok({user_id:row.user_id,email:row.email,employee_code:row.employee_code,role:row.role_code,archived:!!row.archived,deletion_pending:!!row.deletion_pending});
 }
 if(name==='admin_save_employee_v1'){
  if(failSave)return bad('Simulated employee configuration failure');
  Object.assign(row,{employee_code:p.p_employee_code,full_name:p.p_display_name,cashier_display_name:p.p_display_name,role_code:p.p_role_code,email:p.p_email,is_active:p.p_is_active,cashier_is_active:p.p_is_active,cashier_branch_id:p.p_branch_id,max_discount_percent:p.p_max_discount_percent,can_open_drawer:p.p_can_open_drawer});return ok({success:true});
 }
 if(name==='admin_prepare_employee_delete_v1'){Object.assign(row,{is_active:false,deletion_pending:true});return ok({success:true});}
 if(name==='admin_finish_employee_action_v1'){if(p.p_action==='deleted')Object.assign(row,{archived:true,deletion_pending:false});return ok({success:true});}
 if(name==='tkn_public_app_settings')return ok({});
 return ok([]);
}
const admin={
 async createUser(body){authCalls.push({action:'create',body});if([...accounts.values()].some(row=>row.email===body.email&&!row.authDeleted))return bad('User already registered');const id=randomUUID();accounts.set(id,{...body,user_id:id,id,role_code:'staff',is_active:false,full_name:body.user_metadata.full_name});return ok({user:{id,email:body.email}});},
 async updateUserById(id,body){authCalls.push({action:'update',id,body});const row=accounts.get(id);if(!row)return bad('User not found');Object.assign(row,body);return ok({user:{id,email:row.email}});},
 async getUserById(id){const row=accounts.get(id);return row?ok({user:{id,email:row.email}}):bad('User not found');},
 async deleteUser(id,soft){authCalls.push({action:'delete',id,soft});if(failDelete)return bad('Simulated Auth deletion failure');if(soft)accounts.get(id).authDeleted=true;else accounts.delete(id);return ok({user:{id}});}
};
const tokens=new Set(['valid-user']);
const handler=createEmployeeHandler({env:name=>({SUPABASE_URL:'https://inventory-test.supabase.co',SUPABASE_ANON_KEY:'public-test',SUPABASE_SERVICE_ROLE_KEY:'private-test'})[name],createClient:(_url,key)=>key==='private-test'?{auth:{admin}}:{auth:{getUser:async token=>tokens.has(token)?ok({user:owner}):bad('Invalid JWT')},rpc}});
const request=(body,{token='valid-user',origin='http://127.0.0.1:5500',method='POST'}={})=>handler(new Request('https://inventory-test.supabase.co/functions/v1/admin-employee-account',{method,headers:{authorization:'Bearer '+token,origin,'Content-Type':'application/json'},...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})}));
const createBody=code=>({action:'create',employee_code:code,display_name:'พนักงาน '+code,role_code:'cashier',branch_id:branch.id,password:'Pass06',pin:'1234',max_discount_percent:0,can_open_drawer:false,is_active:true});

reset();
assert.equal((await request({}, {token:'forged-jwt'})).status,401);assert.equal(authCalls.length,0);
actorRole='staff';assert.equal((await request(createBody('UNIT01'))).status,403);assert.equal(authCalls.length,0);actorRole='owner';
assert.equal((await request(createBody('UNIT01'),{origin:'https://foreign.example'})).status,403);assert.equal(authCalls.length,0);
assert.equal((await request({}, {method:'OPTIONS'})).status,204);assert.equal((await request({}, {method:'GET'})).status,405);
assert.equal((await request('{invalid')).status,400);assert.equal((await request(' '.repeat(16385))).status,413);
assert.equal((await request({...createBody('UNIT01'),password:'short'})).status,400);assert.equal(authCalls.length,0);
actorRole='admin';assert.equal((await request({...createBody('UNIT01'),role_code:'owner'})).status,403);assert.equal(authCalls.length,0);actorRole='owner';
let response=await request(createBody('UNIT01'));assert.equal(response.status,200);let first=(await response.json()).user_id;
assert.equal(accounts.get(first).is_active,true);assert.equal((await request(createBody('UNIT01'))).status,409);
assert.ok(!JSON.stringify(calls).includes('Pass06'),'Passwords must never reach SQL RPCs or audit payloads');
failSave=true;assert.equal((await request(createBody('ROLLBACK'))).status,400);assert.ok(![...accounts.values()].some(row=>row.employee_code==='ROLLBACK'||row.email==='rollback@staff.tkn.local'));failSave=false;
response=await request({action:'reset_password',user_id:first,password:'New006'});assert.equal(response.status,200);assert.equal(accounts.get(first).password,'New006');assert.ok(!(await response.text()).includes('New006'));
failSave=true;response=await request({...createBody('RENAMED'),action:'update',user_id:first,pin:''});assert.equal(response.status,400);assert.equal(accounts.get(first).email,'unit01@staff.tkn.local');failSave=false;
assert.equal((await request({action:'delete',user_id:owner.id})).status,400);
failDelete=true;response=await request({action:'delete',user_id:first});assert.equal(response.status,502);assert.equal(accounts.get(first).is_active,false);assert.equal(accounts.get(first).deletion_pending,true);
failDelete=false;assert.equal((await request({action:'delete',user_id:first})).status,200);assert.equal(accounts.get(first).authDeleted,true);assert.equal(accounts.get(first).archived,true);
assert.equal((await request({action:'delete',user_id:first})).status,200);
response=await request({...createBody('EVENTUNIT'),role_code:'event_cashier'});assert.equal(response.status,200);assert.equal(accounts.get((await response.json()).user_id).role_code,'event_cashier');
console.log('PASS employee service authentication, permissions, six-character passwords, create rollback, email rollback, protected deletion and deletion retry');

reset();fs.mkdirSync('test-results',{recursive:true});
const sdkPath='test-results/supabase-2.120.0.umd.js';
if(!fs.existsSync(sdkPath)){const r=await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js',{signal:AbortSignal.timeout(30000)});assert.ok(r.ok);fs.writeFileSync(sdkPath,await r.text());}
const umd=fs.readFileSync(sdkPath,'utf8'),b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:owner.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture';tokens.add(token);
const session={access_token:token,refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:owner};
const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true});
let functionRequests=0,passwordUpdates=0,signInChecks=0;
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'th-TH',timezoneId:'Asia/Bangkok',serviceWorkers:'block'});
 await context.addInitScript(session=>localStorage.setItem('sb-inventory-test-auth-token',JSON.stringify(session)),session);
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());let data=[],status=200;
  if(url.pathname.endsWith('/js/supabase-settings.js'))return route.fulfill({contentType:'text/javascript',body:"window.TKN_SUPABASE_CONFIG={url:'https://inventory-test.supabase.co',publishableKey:'sb_publishable_account_fixture_12345'};"});
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:url.pathname.endsWith('/+esm')?`if(!window.supabase){const s=document.createElement('script');s.text=${JSON.stringify(umd)};document.head.append(s);}export const createClient=window.supabase.createClient;`:umd});
  if(url.hostname!=='inventory-test.supabase.co')return route.continue();
  if(url.pathname.endsWith('/functions/v1/admin-employee-account')){
   functionRequests++;await new Promise(resolve=>setTimeout(resolve,100));const result=await handler(new Request(req.url(),{method:'POST',headers:req.headers(),body:req.postData()}));
   return route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()});
  }
  if(url.pathname.includes('/rpc/')){const response=await rpc(url.pathname.split('/').pop(),req.postDataJSON()||{});data=response.error?response.error:response.data;status=response.error?400:200;}
  else if(url.pathname==='/auth/v1/user'){if(req.method()==='PUT')passwordUpdates++;data=owner;}
  else if(url.pathname==='/auth/v1/token'){signInChecks++;data=session;}
  else if(url.pathname.startsWith('/auth/'))data=session;
  return route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)});
 });
 await context.routeWebSocket(/inventory-test\.supabase\.co/,socket=>socket.close());
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/users-admin.html?create=1');await page.locator('#rows tr[data-id]').waitFor();await page.locator('#createEmployeeDialog').waitFor();assert.ok(!page.url().includes('create=1'));await page.locator('#cancelEmployeeBtn').click();
 assert.equal(await page.locator('#rows .delete-user').isDisabled(),true);
 assert.ok(await page.locator('a[data-route-key=password]').count()>0);
 assert.equal(await page.locator('a[data-route-key=createUser]').count(),0);assert.ok(await page.locator('a[data-route-key=users]').count()>0);
 await page.locator('.tkn-mobile-menu').click();await page.locator('#tknLauncherMenuSearch').fill('สร้างผู้ใช้');assert.equal(await page.locator('.tkn-app-launcher a[data-route-key=users]:visible').count(),1);await page.locator('.tkn-app-launcher a[data-route-key=users]').click();await page.locator('#rows tr[data-id]').waitFor();assert.equal(await page.locator('#createEmployeeDialog').isVisible(),false);
 await page.locator('#permissionRole').selectOption('event_cashier');assert.equal(await page.locator('#savePermissions').isDisabled(),true);assert.match(await page.locator('#permissionGrid').textContent(),/ขายเฉพาะ Event/);await page.locator('#permissionRole').selectOption('owner');
 await page.locator('#createEmployeeBtn').click();await page.locator('#newEmployeeCode').fill('BROWSER01');await page.locator('#newDisplayName').fill('พนักงานบนมือถือ');await page.locator('#newBranch').selectOption(branch.id);await page.locator('#newLoginPassword').fill('Pass06');await page.locator('#confirmLoginPassword').fill('Other6');await page.locator('#newPin').fill('1234');
 await page.locator('#newRole').selectOption('event_cashier');assert.equal(await page.locator('#newRole').inputValue(),'event_cashier');await page.locator('#newRole').selectOption('cashier');
 await page.locator('#submitEmployeeBtn').click();await page.waitForFunction(()=>document.querySelector('#createEmployeeMessage').textContent.includes('ไม่ตรงกัน'));assert.equal(functionRequests,0);
 await page.locator('#confirmLoginPassword').fill('Pass06');failNextList=true;await page.locator('#createEmployeeForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
 await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('สร้างผู้ใช้เรียบร้อย แต่ยังโหลดรายการใหม่ไม่ได้'));await page.locator('#createEmployeeDialog').waitFor({state:'hidden'});assert.equal(functionRequests,1);assert.equal(accounts.size,2);assert.equal(await page.locator('#newLoginPassword').inputValue(),'');
 await page.locator('#reload').click();await page.locator('#rows tr').filter({hasText:'BROWSER01'}).waitFor();await page.locator('#search').fill('');
 let row=page.locator('#rows tr').filter({hasText:'BROWSER01'});await row.waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'User cards must fit a phone');
 await row.locator('.employee-code').fill('BROWSER02');await row.locator('.save').click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('Login เรียบร้อย'));
 row=page.locator('#rows tr').filter({hasText:'BROWSER02'});await row.locator('.reset-login-password').click();await page.locator('#employeeNewPassword').fill('New006');await page.locator('#employeeConfirmPassword').fill('Other6');await page.locator('#saveEmployeePassword').click();await page.waitForFunction(()=>document.querySelector('#employeePasswordMessage').textContent.includes('ไม่ตรงกัน'));
 await page.locator('#employeeConfirmPassword').fill('New006');await page.screenshot({path:'test-results/users-mobile-password.png'});const before=functionRequests;
 await page.locator('#employeePasswordForm').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await page.locator('#employeePasswordDialog').waitFor({state:'hidden'});assert.equal(functionRequests,before+1);assert.equal(await page.locator('#employeeNewPassword').inputValue(),'');
 await row.locator('.delete-user').click();await page.locator('#deleteAccountConfirm').fill('WRONG');await page.locator('#confirmDeleteEmployee').click();await page.waitForFunction(()=>document.querySelector('#deleteEmployeeMessage').textContent.includes('ให้ตรงกัน'));
 await page.locator('#deleteAccountConfirm').fill('BROWSER02');failDelete=true;await page.locator('#confirmDeleteEmployee').click();await page.waitForFunction(()=>document.querySelector('#deleteEmployeeMessage').textContent.includes('ปิดบัญชีแล้ว'));
 failDelete=false;await page.locator('#confirmDeleteEmployee').click();await page.locator('#deleteEmployeeDialog').waitFor({state:'hidden'});assert.equal(await page.locator('#rows tr[data-id]').count(),1);
 await page.screenshot({path:'test-results/users-mobile-after-delete.png'});
 await page.goto(base+'/set-password.html?change=1');await page.locator('#passwordForm').waitFor();assert.equal(await page.locator('h1').textContent(),'เปลี่ยนรหัสผ่าน');await page.locator('#newPassword').fill('Own006');await page.locator('#confirmPassword').fill('Own006');await page.locator('#savePassword').click();await page.waitForFunction(()=>document.querySelector('#passwordMessage').textContent.includes('ทดสอบเข้าสู่ระบบด้วยอีเมลสำเร็จ'));assert.equal(passwordUpdates,1);assert.equal(signInChecks,1);
 assert.deepEqual(errors,[]);await context.close();
 fs.writeFileSync('test-results/employee-accounts.json',JSON.stringify({status:'passed',mobileWidth:390,create:true,updateCode:true,resetPassword:true,deleteRetry:true,selfPasswordChange:true,duplicateSubmitBlocked:true,productionAccountMutations:0,errors},null,2));
 console.log('PASS mobile create/update/password/delete UI, duplicate-submit protection, deletion retry and own password change; no production mutations');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}

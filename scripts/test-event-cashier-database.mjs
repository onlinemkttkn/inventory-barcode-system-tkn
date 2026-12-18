import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
export async function runEventCashierChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
 const actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const denied=async(fn,pattern)=>{await db.exec('savepoint pin_reject');let error;try{await fn();}catch(e){error=e;}await db.exec('rollback to pin_reject;release pin_reject');assert.ok(error);assert.match(error.message,pattern);};
 await db.exec('reset role;begin');
 try{
  const branch=await value("select id from public.branches where code='BR001'"),category=await value('select id from public.categories limit 1'),unit=await value('select id from public.units limit 1');
  const user=await value("insert into auth.users(email,email_confirmed_at) values('pin-event@staff.tkn.local',now()) returning id");
  await actor(owner);await value("select public.admin_save_employee_v1($1,'PINTEST','ผู้ขาย PIN เดิม','event_cashier',null,'2468',0,false,true,'pin-event@staff.tkn.local')",[user]);
  await db.exec('reset role');const product=await value("insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values('PIN-EVENT','PIN-EVENT','PIN Event',$1,$2,5,20,true) returning id",[category,unit]);await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,20)',[branch,product]);
  await actor(owner);const events=[];for(let n=0;n<3;n++)events.push(await value("select public.event_create_v1($1,$2,$3,$4,current_date,current_date,'')",[randomUUID(),'PIN Event '+n,branch,n===2?owner:user]));
  await value('select public.event_allocate_v1($1,$2,$3)',[events[0].id,randomUUID(),JSON.stringify([{product_id:product,quantity:5,unit_price:20,basket:'PIN'}])]);
  await denied(()=>value("select public.event_cashier_unlock_v1($1,'PINTEST','2468')",[events[0].id]),/EVENT_ASSIGNED_CASHIER_REQUIRED/);
  await actor(user);await denied(()=>value("select public.event_cashier_unlock_v1($1,'PINTEST','2468')",[events[2].id]),/EVENT_ACCESS_DENIED/);
  const id=events[0].id,device=randomUUID(),secret='a'.repeat(64),unlock=pin=>value("select public.event_cashier_unlock_v1($1,' pintest ',$2)",[id,pin]);
  const profile=await value('select public.event_cashier_profile_v1($1)',[id]);assert.equal(profile.employee_code,'PINTEST');assert.equal(profile.user_id,user);assert.equal(JSON.stringify(profile).includes('pin_hash'),false);
  await denied(()=>value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]),/EVENT_CASHIER_PIN_REQUIRED/);
  for(let n=0;n<5;n++){const wrong=await unlock('0000');assert.equal(wrong.ok,false);assert.equal(wrong.error,n===4?'CASHIER_PIN_LOCKED':'INVALID_CASHIER_PIN');}
  assert.equal((await unlock('2468')).error,'CASHIER_PIN_LOCKED');
  await denied(()=>db.query('select * from public.event_cashier_unlocks'),/permission denied/i);
  await db.exec('reset role');await db.query("update public.event_cashier_unlocks set locked_until=now()-interval '1 second' where user_id=$1",[user]);await actor(user);
  const verified=await unlock('2468');assert.equal(verified.ok,true);assert.equal(verified.profile.credential_version,profile.credential_version);
  await denied(()=>value('select public.event_prepare_v1($1,$2,$3)',[events[1].id,device,secret]),/EVENT_CASHIER_PIN_REQUIRED/);
  const ready=await value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]);assert.equal(ready.cashier_profile.employee_code,'PINTEST');assert.equal(await value('select count(*) from public.cashier_shifts'),0,'Event unlock must not open a retail shift');
  await db.exec('reset role');await db.query("update public.cashier_profiles set pin_hash=extensions.crypt('1357',extensions.gen_salt('bf')) where user_id=$1",[user]);await actor(user);
  assert.equal((await unlock('2468')).ok,false);await denied(()=>value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]),/EVENT_CASHIER_PIN_REQUIRED/);
  const changed=await unlock('1357');assert.equal(changed.ok,true);assert.notEqual(changed.profile.credential_version,profile.credential_version);
  const bill={id:randomUUID(),sequence:1,receipt_no:ready.event.code+'-000001',sold_at:new Date().toISOString(),total:20,received:20,items:[{product_id:product,quantity:1,unit_price:20}]};
  const sync=()=>value('select public.event_sync_bill_v1($1,$2,$3,$4)',[id,device,secret,JSON.stringify(bill)]);const first=await sync(),again=await sync();assert.deepEqual(first,again);await actor(owner);assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,product])),15);await actor(user);
  await db.exec('reset role');await db.query('update public.cashier_profiles set is_active=false where user_id=$1',[user]);await actor(user);assert.equal((await unlock('1357')).ok,false);assert.equal((await value('select public.event_cashier_profile_v1($1)',[id])).is_active,false);
  await denied(()=>value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]),/EVENT_CASHIER_PIN_REQUIRED/);
  await db.exec('reset role;set role anon');await denied(()=>value("select public.event_cashier_unlock_v1($1,'PINTEST','1357')",[id]),/permission denied/i);
 }finally{await db.exec('rollback;reset role');await actor(owner);}
}

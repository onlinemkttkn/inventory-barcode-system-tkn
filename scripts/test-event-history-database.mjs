import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function runEventHistoryChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
 const actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const rejects=async(fn,pattern)=>{await db.exec('savepoint history_reject');let error;try{await fn();}catch(e){error=e;}await db.exec('rollback to history_reject;release history_reject');assert.ok(error,'Expected history access rejection');assert.match(error.message,pattern);};
 await db.exec('reset role;begin');
 try{
  const branch=await value("select id from public.branches where code='BR001'"),otherBranch=await value("select id from public.branches where code='BR002'"),category=await value('select id from public.categories limit 1'),unit=await value('select id from public.units limit 1');
  const seller=await value("insert into auth.users(email,email_confirmed_at) values('history-seller@staff.tkn.local',now()) returning id"),outsider=await value("insert into auth.users(email,email_confirmed_at) values('history-outsider@staff.tkn.local',now()) returning id");
  const product=await value("insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values('EVENT-HISTORY','EVENT-HISTORY','สินค้าประวัติงาน',$1,$2,5,20,true) returning id",[category,unit]);
  await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,100)',[branch,product]);
  await actor(owner);
  for(const [id,code,role] of [[seller,'HISTORYSELL','event_cashier'],[outsider,'HISTORYOUT','cashier']])await value('select public.admin_save_employee_v1($1,$2,$2,$3,null,\'1234\',0,false,true,$4)',[id,code,role,code.toLowerCase()+'@staff.tkn.local']);
  const event=await value("select public.event_create_v1($1,'ประวัติ Event',$2,$3,current_date,current_date,'ทดสอบ')",[randomUUID(),branch,seller]),other=await value("select public.event_create_v1($1,'ยังไม่ปิดงาน',$2,$3,current_date,current_date,'')",[randomUUID(),branch,owner]);
  const archive=(id,enabled)=>value('select public.event_set_archived_v1($1,$2)',[id,enabled]);
  await rejects(()=>archive(other.id,true),/EVENT_CLOSE_BEFORE_ARCHIVE/);
  await value('select public.event_allocate_v1($1,$2,$3)',[event.id,randomUUID(),JSON.stringify([{product_id:product,quantity:60,unit_price:20,basket:'ประวัติ'}])]);
  const device=randomUUID(),secret='f'.repeat(64);await actor(seller);
  assert.equal((await value("select public.event_cashier_unlock_v1($1,'HISTORYSELL','1234')",[event.id])).ok,true);
  await value('select public.event_prepare_v1($1,$2,$3)',[event.id,device,secret]);
  for(let sequence=1;sequence<=53;sequence++)await value('select public.event_sync_bill_v1($1,$2,$3,$4)',[event.id,device,secret,JSON.stringify({id:randomUUID(),sequence,receipt_no:event.code+'-'+String(sequence).padStart(6,'0'),sold_at:new Date().toISOString(),total:20,received:20,items:[{product_id:product,quantity:1,unit_price:20,name:'สินค้าประวัติงาน'}]})]);
  await value('select public.event_finish_v1($1,$2,$3,53)',[event.id,device,secret]);
  await actor(owner);await value('select public.event_close_v1($1,$2)',[event.id,JSON.stringify([{product_id:product,returned:7,lost:0}])]);
  const invariants=async()=>{
   await db.exec('reset role');const result=await value("select jsonb_build_object('stock',(select jsonb_agg(to_jsonb(i) order by i.branch_id,i.product_id) from public.branch_inventory i where product_id=$1),'sales',(select jsonb_agg(to_jsonb(b) order by sequence) from public.pos_event_bills b where event_id=$2),'terminal',(select to_jsonb(t) from public.pos_event_terminals t where event_id=$2),'branch',(select is_active from public.branches where id=$3))",[product,event.id,event.branch_id]);await actor(owner);return result;
  };
  const before=await invariants(),first=await archive(event.id,true);assert.ok(first.event.archived_at);assert.equal(first.event.status,'CLOSED');
  assert.equal((await archive(event.id,true)).event.archived_at,first.event.archived_at);
  assert.equal((await value('select public.event_catalog_v1()')).events.find(e=>e.id===event.id).archived_at,first.event.archived_at);
  const restored=await archive(event.id,false);assert.equal(restored.event.archived_at,null);assert.equal(restored.event.status,'CLOSED');await archive(event.id,false);
  assert.deepEqual(await invariants(),before,'Archive/restore must not change stock, bills, returned quantities, terminal or branch activity');
  assert.equal(Number(await value("select count(*) from public.app_action_logs where entity_id=$1 and action in ('EVENT_ARCHIVED','EVENT_RESTORED')",[event.id])),2);
  await rejects(()=>archive(event.id,null),/INVALID_EVENT_ARCHIVE_REQUEST/);
  const history=(id=event.id,before=null,limit=20)=>value('select public.event_bill_history_v1($1,$2,$3)',[id,before,limit]);
  const all=[];let cursor=null;do{const page=await history(event.id,cursor);all.push(...page.bills);cursor=page.next_before;}while(cursor);
  assert.deepEqual(all.map(b=>b.sequence),Array.from({length:53},(_,n)=>53-n));assert.equal(new Set(all.map(b=>b.id)).size,53);assert.ok(!/secret|pin_hash|credential_version/.test(JSON.stringify(all)));
  for(const args of [[event.id,null,0],[event.id,null,501],[event.id,0,20]])await rejects(()=>history(...args),/INVALID_EVENT_HISTORY_PAGE/);
  await actor(seller);assert.equal((await history()).bills.length,20);await rejects(()=>archive(event.id,true),/EVENT_ACCOUNT_ONLY|PERMISSION_DENIED/);await rejects(()=>value('select public.event_prepare_v1($1,$2,$3)',[event.id,device,secret]),/EVENT_NOT_OPEN/);
  await actor(outsider);await rejects(()=>history(),/EVENT_ACCESS_DENIED/);
  await actor(owner);await value('select public.event_set_manager_v3($1,$2,true,false)',[event.id,outsider]);await actor(outsider);assert.equal((await history()).bills.length,20);await rejects(()=>archive(event.id,true),/PERMISSION_DENIED/);
  await db.exec('reset role');const role=await value("insert into public.app_roles(code,name_th,is_active,sort_order) values('history_manager','History manager',true,99) returning id");await db.query("insert into public.app_role_permissions(role_id,permission_id) select $1,id from public.app_permissions where code='inventory.transfer'",[role]);await db.query('update public.app_user_roles set is_active=false where user_id=$1',[outsider]);await db.query('insert into public.app_user_roles(user_id,role_id) values($1,$2)',[outsider,role]);await db.query('update public.profiles set branch_id=$1 where id=$2',[otherBranch,outsider]);await db.query('update public.pos_event_access_managers set is_active=false where user_id=$1',[outsider]);await actor(outsider);
  await rejects(()=>archive(event.id,true),/EVENT_ACCESS_DENIED/);await rejects(()=>history(),/EVENT_ACCESS_DENIED/);
  await db.exec('reset role');await db.query('update public.profiles set is_active=false where id=$1',[seller]);await actor(seller);await rejects(()=>history(),/EVENT_ACCESS_DENIED/);
  await db.exec('reset role;set role anon');await rejects(()=>history(),/permission denied/i);await rejects(()=>archive(event.id,true),/permission denied/i);
 }finally{await db.exec('rollback;reset role');await actor(owner);}
}

import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
export async function runEventAccountDatabaseChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0],actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const rejects=async(fn,pattern)=>{await db.exec('savepoint event_account_reject');let error;try{await fn();}catch(e){error=e;}await db.exec('rollback to event_account_reject;release event_account_reject');assert.ok(error,'Expected denial');assert.match(error.message,pattern);};
 await db.exec('reset role;begin');
 try{
  const user=await value("insert into auth.users(email,email_confirmed_at) values('event-account@staff.tkn.local',now()) returning id"),branch=await value("select id from public.branches where code='BR001'"),cat=await value('select id from public.categories limit 1'),unit=await value('select id from public.units limit 1');
  const product=await value("insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values('EVENT-ACCOUNT-STOCK','EVENT-ACCOUNT-STOCK','สินค้าบัญชี Event',$1,$2,5,20,true) returning id",[cat,unit]);await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,30)',[branch,product]);await actor(owner);
  await value("select public.admin_save_employee_v1($1,'EVENTACCOUNT','พนักงาน Event','event_cashier',null,'1234',0,false,true,'event-account@staff.tkn.local')",[user]);
  const events=[];for(let n=0;n<2;n++){const id=randomUUID();await value("select public.event_create_v1($1,$2,$3,$4,current_date,current_date,'')",[id,'Assigned Event '+n,branch,owner]);await value('select public.event_assign_cashier_v2($1,$2)',[id,user]);await value('select public.event_allocate_v1($1,$2,$3)',[id,randomUUID(),JSON.stringify([{product_id:product,quantity:5,unit_price:20,basket:'ตะกร้า'}])]);events.push(id);}
  const other=await value("select public.event_create_v1($1,'Other event',$2,$3,current_date,current_date,'')",[randomUUID(),branch,owner]);
  await actor(user);const context=await value('select public.current_access_context()');assert.equal(context.role,'event_cashier');assert.equal(context.event_only,true);assert.equal(context.is_active,true);assert.deepEqual(context.permissions,['event.pos.use']);assert.match(context.landing_page,/event-pos.html\?choose=1/);
  const catalog=await value('select public.event_catalog_v1()');assert.equal(catalog.event_only,true);assert.equal(catalog.can_manage,false);assert.deepEqual(catalog.branches,[]);assert.deepEqual(catalog.cashiers,[]);assert.deepEqual(catalog.events.map(e=>e.id).sort(),events.sort());
  assert.equal((await db.query('select * from public.products')).rows.length,0);assert.equal((await db.query('select * from public.branch_inventory')).rows.length,0);
  await rejects(()=>value('select public.event_snapshot_v1($1)',[other.id]),/EVENT_ACCESS_DENIED/);
  const device=randomUUID(),secret='e'.repeat(64),snap=await value('select public.event_prepare_v1($1,$2,$3)',[events[0],device,secret]);assert.equal(snap.event_only,true);
  const bill={id:randomUUID(),sequence:1,receipt_no:snap.event.code+'-000001',sold_at:new Date().toISOString(),items:[{product_id:product,quantity:1,unit_price:20}],total:20,received:100};
  const post=()=>value('select public.event_sync_bill_v1($1,$2,$3,$4)',[events[0],device,secret,JSON.stringify(bill)]);const sale=await post();assert.deepEqual(await post(),sale);assert.equal(Number((await value('select public.event_snapshot_v1($1)',[events[0]])).items[0].remaining),4);
  assert.equal(await value("select public.user_has_permission('pos.sell')"),false);assert.equal(await value('select public.is_active_user()'),false);
  await value('select public.event_finish_v1($1,$2,$3,1)',[events[0],device,secret]);
  await rejects(()=>value('select public.event_close_v1($1,\'[]\')',[events[0]]),/EVENT_ACCOUNT_ONLY|PERMISSION_DENIED/);
  await rejects(()=>value("select public.create_pos_sale($1,$2,0,'CASH',20)",[branch,JSON.stringify([{product_id:product,quantity:1,unit_price:20}])]),/EVENT_ACCOUNT_ONLY/);
  // Check all exposed store RPCs, including historical APIs with weaker checks.
  const functions=(await db.query(`select p.proname,p.oid, 'public.'||quote_ident(p.proname)||'('||coalesce((select string_agg('NULL::'||format_type(t,null),',' order by ord) from unnest(p.proargtypes::oid[]) with ordinality x(t,ord)),'')||')' call
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang where n.nspname='public' and p.prokind='f' and not p.proisstrict and p.provolatile<>'i' and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype) and l.lanname in ('sql','plpgsql') and has_function_privilege('authenticated',p.oid,'EXECUTE')
   and p.proname not in ('event_catalog_v1','event_snapshot_v1','event_prepare_v1','event_sync_bill_v1','event_finish_v1','current_access_context','user_has_permission','is_active_user','is_admin','current_profile_role','event_general_access_guard_v2','tkn_public_app_settings')`)).rows;
  for(const f of functions)await rejects(()=>db.query('select '+f.call),/EVENT_ACCOUNT_ONLY/);
  assert.ok(functions.length>100);console.log('PASS Event-only account denied '+functions.length+' retail, warehouse, report and administrative RPCs');
  await db.exec('reset role');await db.query("insert into public.app_user_roles(user_id,role_id) select $1,id from public.app_roles where code='owner'",[user]);await db.exec('set role authenticated');assert.equal(await value('select public.is_admin()'),false);assert.deepEqual((await value('select public.current_access_context()')).permissions,['event.pos.use'],'An extra role must not bypass the Event-only boundary');
  await actor(owner);assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,product])),20);assert.equal(await value("select public.user_has_permission('user.manage')"),true);
  await rejects(()=>value("select public.admin_set_role_permissions('event_cashier',array['pos.sell'])"),/EVENT_ROLE_PERMISSIONS_FIXED/);
  await rejects(()=>value('select public.event_assign_cashier_v2($1,$2)',[events[0],owner]),/EVENT_ASSIGNMENT_LOCKED/);
  await db.exec('reset role');await db.query('update public.profiles set is_active=false where id=$1',[user]);await db.query('update public.app_user_roles set is_active=false where user_id=$1',[user]);await actor(user);assert.equal((await value('select public.current_access_context()')).event_only,true);await rejects(()=>value('select public.event_catalog_v1()'),/EVENT_ACCESS_DENIED/);await rejects(()=>value("select public.find_product_by_barcode('EVENT-ACCOUNT-STOCK')"),/EVENT_ACCOUNT_ONLY/);
 }finally{await db.exec('rollback;reset role');await actor(owner);}
}

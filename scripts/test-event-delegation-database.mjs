import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
export async function runEventDelegationDatabaseChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0],actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const denied=async(fn,pattern)=>{await db.exec('savepoint delegation_reject');let error;try{await fn();}catch(e){error=e;}await db.exec('rollback to delegation_reject;release delegation_reject');assert.ok(error,'Expected delegation denial');assert.match(error.message,pattern);};
 await db.exec('reset role;begin');
 try{
  const branch=await value("select id from public.branches where code='BR001'"),users=[];
  for(let n=0;n<3;n++)users.push(await value('insert into auth.users(email,email_confirmed_at) values($1,now()) returning id',['delegate-'+n+'@staff.tkn.local']));
  await actor(owner);for(let n=0;n<users.length;n++)await value('select public.admin_save_employee_v1($1,$2,$3,$4,$5,\'1234\',0,false,true,$6)',[users[n],'DELEGATE'+n,'พนักงาน '+n,n===2?'cashier':'event_cashier',branch,'delegate-'+n+'@staff.tkn.local']);
  const [manager,seller,retail]=users,events=[];for(let n=0;n<2;n++){const event=await value("select public.event_create_v1($1,$2,$3,$4,current_date,current_date,'')",[randomUUID(),'Delegation '+n,branch,owner]);events.push(event.id);}
  await value('select public.event_set_manager_v3($1,$2,true,false)',[events[0],manager]);
  await actor(manager);const context=await value('select public.current_access_context()');assert.equal(context.event_only,true);assert.equal(context.event_assignment_manager,true);assert.ok(context.permissions.includes('event.access.assign'));assert.ok(!context.permissions.includes('user.manage'));
  assert.deepEqual((await value('select public.event_catalog_v1()')).events.map(e=>e.id),[events[0]]);
  const access=await value('select public.event_access_catalog_v3($1)',[events[0]]);assert.equal(access.capabilities.can_assign,true);assert.equal(access.capabilities.can_delegate,false);assert.equal(access.capabilities.can_restrict_accounts,false);assert.equal(access.capabilities.stock_manager,false);assert.deepEqual(access.manager_candidates,[]);assert.ok(access.cashiers.every(p=>p.event_only));assert.ok(!access.cashiers.some(p=>p.id===retail));
  await value('select public.event_assign_seller_v3($1,$2,false)',[events[0],seller]);assert.equal((await value('select public.event_snapshot_v1($1)',[events[0]])).event.cashier_id,seller);
  await value('select public.event_assign_cashier_v2($1,$2)',[events[0],seller]);
  await denied(()=>value('select public.event_assign_seller_v3($1,$2,false)',[events[1],seller]),/EVENT_ASSIGNMENT_PERMISSION_DENIED/);
  await denied(()=>value('select public.event_set_manager_v3($1,$2,true,false)',[events[0],manager]),/EVENT_DELEGATION_PERMISSION_DENIED/);
  await denied(()=>value('select public.event_set_manager_v3($1,$2,true,false)',[events[0],seller]),/EVENT_DELEGATION_PERMISSION_DENIED/);
  await denied(()=>value('select public.event_assign_seller_v3($1,$2,true)',[events[0],retail]),/EVENT_ACCOUNT_MODE_PERMISSION_DENIED/);
  await denied(()=>value('select public.event_assign_seller_v3($1,$2,false)',[events[0],retail]),/EVENT_ASSIGN_EVENT_ACCOUNT_ONLY/);
  await denied(()=>value('select * from public.pos_event_access_managers'),/permission denied/);
  await actor(owner);assert.equal(await value('select role from public.profiles where id=$1',[retail]),'cashier');
  await denied(()=>value('select public.event_assign_seller_v3($1,$2,true)',[events[0],owner]),/EVENT_PROTECTED_ACCOUNT/);assert.equal((await value('select public.event_snapshot_v1($1)',[events[0]])).event.cashier_id,seller);
  await value('select public.event_assign_seller_v3($1,$2,true)',[events[0],retail]);assert.equal(await value('select role from public.profiles where id=$1',[retail]),'event_cashier');
  await value('select public.event_set_manager_v3($1,$2,false,false)',[events[0],manager]);
  await actor(manager);assert.equal((await value('select public.current_access_context()')).event_assignment_manager,false);assert.deepEqual((await value('select public.event_catalog_v1()')).events,[]);await denied(()=>value('select public.event_assign_seller_v3($1,$2,false)',[events[0],seller]),/EVENT_ASSIGNMENT_PERMISSION_DENIED/);
  await actor(owner);await value('select public.event_set_manager_v3($1,$2,true,false)',[events[0],manager]);
  await db.exec('reset role');await db.query('update public.profiles set is_active=false where id=$1',[manager]);await actor(manager);await denied(()=>value('select public.event_assign_seller_v3($1,$2,false)',[events[0],seller]),/EVENT_ASSIGNMENT_PERMISSION_DENIED/);
 }finally{await db.exec('rollback;reset role');await actor(owner);}
}

import assert from 'node:assert/strict';

export async function runEmployeeDatabaseChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
 const actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 try{
  await db.exec('reset role');
  const employee=await value("insert into auth.users(email,email_confirmed_at) values('account-fixture@staff.tkn.local',now()) returning id");
  const duplicate=await value("insert into auth.users(email,email_confirmed_at) values('account-duplicate@staff.tkn.local',now()) returning id");
  const admin=await value("insert into auth.users(email,email_confirmed_at) values('account-admin@example.test',now()) returning id");
  await actor(owner);
  const branch=await value("select id from public.branches where code='BR001'");
  const save=(id,code,role='cashier',discount=0)=>db.query("select public.admin_save_employee_v1($1,$2,'พนักงานทดสอบ',$3,$4,'1234',$5,false,true,$6)",[id,code,role,branch,discount,code.toLowerCase()+'@staff.tkn.local']);
  await save(employee,'ACCOUNT-TEST');
  assert.equal(await value('select is_active from public.profiles where id=$1',[employee]),true);
  assert.equal(await value('select employee_code from public.cashier_profiles where user_id=$1',[employee]),'ACCOUNT-TEST');
  await assert.rejects(()=>save(duplicate,'ACCOUNT-TEST','manager'),/duplicate key/i);
  assert.equal(await value('select role from public.profiles where id=$1',[duplicate]),'staff','Failed cashier creation must roll back role changes');
  assert.equal(await value('select count(*)::int from public.app_user_roles where user_id=$1',[duplicate]),0);
  await assert.rejects(()=>save(employee,'ACCOUNT-TEST','cashier',101),/INVALID_MAX_DISCOUNT/);
  await db.query("select public.admin_set_user_role_safe($1,'admin',null,true)",[admin]);
  await assert.rejects(()=>db.query("select public.admin_employee_target_v1($1,'delete')",[owner]),/CANNOT_DELETE_SELF/);
  await actor(admin);await assert.rejects(()=>db.query("select public.admin_employee_target_v1($1,'reset_password')",[owner]),/OWNER_REQUIRED/);
  await actor(employee);
  const access=await value('select public.current_access_context()');assert.ok(access.permissions.includes('inventory.view'));assert.ok(access.permissions.includes('pos.sell'));assert.ok(!access.permissions.includes('user.manage'));
  await assert.rejects(()=>db.query("select public.admin_employee_target_v1($1,'reset_password')",[owner]),/permission|สิทธิ์/i);
  await db.exec('reset role');
  const shift=await value("insert into public.cashier_shifts(cashier_user_id,employee_code,branch_id,opened_by) values($1,'ACCOUNT-TEST',$2,$3) returning id",[employee,branch,owner]);
  const history=await value("insert into public.app_action_logs(action,entity_type,entity_id,created_by) values('ACCOUNT_HISTORY_FIXTURE','USER',$1,$2) returning id",[employee,employee]);
  await actor(owner);await assert.rejects(()=>db.query('select public.admin_prepare_employee_delete_v1($1)',[employee]),/CLOSE_CASHIER_SHIFT_FIRST/);
  await db.exec('reset role');await db.query("update public.cashier_shifts set status='CLOSED',closed_at=now() where id=$1",[shift]);await actor(owner);
  await db.query('select public.admin_prepare_employee_delete_v1($1)',[employee]);
  assert.equal(await value('select is_active from public.profiles where id=$1',[employee]),false);
  assert.equal(await value('select deletion_pending from public.profiles where id=$1',[employee]),true);
  await assert.rejects(()=>db.query("select public.admin_set_user_role_safe($1,'cashier',$2,true)",[employee,branch]),/ACCOUNT_DELETION_PENDING/);
  await db.query("select public.admin_finish_employee_action_v1($1,'deleted')",[employee]);
  const listed=(await db.query('select public.admin_list_users() account')).rows.map(row=>row.account);assert.ok(!listed.some(row=>row.user_id===employee));
  const again=await value("select public.admin_finish_employee_action_v1($1,'deleted')",[employee]);assert.equal(again.already_deleted,true);
  assert.equal(await value('select count(*)::int from public.app_action_logs where id=$1',[history]),1,'Account removal must preserve history');
  assert.equal(await value('select count(*)::int from public.cashier_shifts where id=$1',[shift]),1);
  await actor(employee);const deletedAccess=await value('select public.current_access_context()');assert.equal(deletedAccess.is_active,false);assert.deepEqual(deletedAccess.permissions,[]);
 }finally{await actor(owner);}
}

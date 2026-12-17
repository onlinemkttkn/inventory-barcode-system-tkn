import assert from 'node:assert/strict';
export async function runRemainingDatabaseChecks(db,{owner}){
 await db.exec('begin');
 const one=async(sql,p=[])=>{await db.exec('savepoint remaining_case');try{const x=Object.values((await db.query(sql,p)).rows[0])[0];await db.exec('release savepoint remaining_case');return x;}catch(e){await db.exec('rollback to savepoint remaining_case;release savepoint remaining_case');throw e;}};
 try{
  await db.exec('reset role');const branch=await one("select id from public.branches where code='BR001'"),other=await one("select id from public.branches where code='BR002'");
  await db.query("insert into public.suppliers(supplier_code,supplier_name) select 'PAGE-SUP-'||n,'ผู้จำหน่าย '||n from generate_series(1,1005)n");
  await db.query("insert into public.sales(sale_no,branch_id,payment_method,customer_name) select 'PAGE-SALE-'||n,$1,'CASH',case when n=1005 then 'LAST %_,() CUSTOMER' else 'ผู้ซื้อ' end from generate_series(1,1005)n",[branch]);
  await db.query("insert into public.audit_logs(action_type,entity_type,action_label,details,branch_id) select 'UPDATE','PRODUCT','PAGE-AUDIT-'||n,jsonb_build_object('note',n),$1 from generate_series(1,2005)n",[branch]);
  const product=await one("insert into public.products(product_code,name,cost_price,selling_price) values('PRICE-SAFE','ชื่อที่ต้องรักษา',10,20) returning id");
  await db.exec('set role authenticated');
  const list=(kind,search,page=1,branchId=null)=>one("select public.business_records_page_v1($1,$2,$3,'','','',null,null,$4,50)",[kind,search,branchId,page]);
  assert.equal((await list('suppliers','PAGE-SUP-',21)).items.length,5);assert.equal((await list('suppliers','PAGE-SUP-',21)).total,1005);
  assert.equal((await list('sales','PAGE-SALE-',21)).items.length,5);assert.equal((await list('sales','%_,()')).total,1);assert.equal((await list('sales','PAGE-SALE-',1,other)).total,0);
  assert.equal((await list('audit','PAGE-AUDIT-',41)).total,2005);assert.equal((await list('audit','PAGE-AUDIT-',41)).items.length,5);
  assert.ok(Array.isArray((await list('member_history','')).items));
  await assert.rejects(()=>one("select public.business_records_page_v1('audit','',null,'','','','2026-12-18','2026-12-17')"),/INVALID_DATE_RANGE/);
  const supplier={supplier_code:'PAGE-NEW',supplier_name:'ผู้จำหน่ายใหม่',payment_terms_days:30};
  const create=payload=>one("select public.create_supplier_safe_v1($1::jsonb,'supplier-test-idempotency')",[JSON.stringify(payload)]);
  const created=await create(supplier);assert.ok(created.supplier.id);assert.equal((await create(supplier)).replayed,true);
  await assert.rejects(()=>create({...supplier,supplier_name:'ข้อมูลต่างกัน'}),/IDEMPOTENCY_KEY_CONFLICT/);
  const price=(cost,selling,ec=10,ep=20)=>one('select public.update_product_prices_safe_v1($1,$2,$3,$4,$5)',[product,ec,ep,cost,selling]);
  assert.equal(Number((await price(12,25)).selling_price),25);assert.equal(Number((await price(12,25)).cost_price),12);
  await assert.rejects(()=>price(13,26),/PRICE_CHANGED/);await assert.rejects(()=>price(-1,25,12,25),/INVALID_PRICE/);
  assert.equal(await one('select name from public.products where id=$1',[product]),'ชื่อที่ต้องรักษา');
  await db.exec('reset role');await db.query('update public.profiles set branch_id=$1 where id=$2',[branch,owner]);
  await db.exec("delete from public.app_role_permissions where permission_id=(select id from public.app_permissions where code='member.all_branches') and role_id in(select role_id from public.app_user_roles where user_id=auth.uid())");await db.exec('set role authenticated');
  assert.equal(await one("select public.user_has_permission('member.all_branches')"),false);
  await assert.rejects(()=>list('member_history','',1,other),/BRANCH_SCOPE_DENIED/);
  await db.exec('reset role');await db.exec("delete from public.app_role_permissions where permission_id=(select id from public.app_permissions where code='pos.sell') and role_id in(select role_id from public.app_user_roles where user_id=auth.uid())");await db.exec('set role authenticated');
  assert.equal(await one("select public.user_has_permission('pos.sell')"),false);
  const newMember=await one("select to_jsonb(public.create_member('0811111111','สมาชิกตามสิทธิ์',null,null,null,$1,null))",[branch]);assert.ok(newMember.member_no);
  await assert.rejects(()=>one("select public.create_member('0811111112','ต่างสาขา',null,null,null,$1,null)",[other]),/BRANCH_SCOPE_DENIED/);
  await db.exec('set role anon');await assert.rejects(()=>list('audit',''),/permission denied/i);await db.exec('set role authenticated');
 }finally{await db.exec('rollback');}
}

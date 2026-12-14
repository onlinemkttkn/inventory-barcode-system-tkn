import assert from 'node:assert/strict';

export async function runAllBranchDatabaseChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
 await db.exec('reset role;begin');
 try{
  const a=await value("select id from public.branches where code='BR001'"),b=await value("select id from public.branches where code='BR002'");
  const c=await value("insert into public.branches(code,name,is_active) values('SCOPE-C','สาขาปิดที่ยังมีสต็อก',false) returning id");
  const category=await value("insert into public.categories(code,name) values('SCOPE','ทดสอบขอบเขต') returning id"),other=await value("insert into public.categories(code,name) values('SCOPE-OTHER','หมวดอื่นทดสอบ') returning id");
  const unit=await value('select id from public.units limit 1');
  const product=async(code,cost,minimum=0,active=true,cat=category)=>value('insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,minimum_stock,is_active) values($1,$1,$1,$2,$3,$4::numeric,$4::numeric*2,$5,$6) returning id',[code,cat,unit,cost,minimum,active]);
  const main=await product('SCOPE-A',10,5),zero=await product('SCOPE-ZERO',2,5),transit=await product('SCOPE-TRANSIT',7,5),inactive=await product('SCOPE-INACTIVE',3,0,false),different=await product('SCOPE-OTHER',8,0,true,other);
  await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$4,6),($2,$4,20),($3,$4,5),($1,$5,0),($1,$6,3),($3,$7,2),($1,$8,1)',[a,b,c,main,zero,transit,inactive,different]);
  await db.query("insert into public.products(product_code,barcode,name,category_id,unit_id) select 'SCOPE-BULK-'||lpad(n::text,4,'0'),'SCOPE-BULK-'||lpad(n::text,4,'0'),'SCOPE-BULK-'||lpad(n::text,4,'0'),$1,$2 from generate_series(1,1005) n",[category,unit]);
  await db.exec('set role authenticated');
  const packed=await value("select public.tkn_v5309_commit_box_to_waiting('TKN-B-GEN-S01',$1::jsonb,'ทดสอบขอบเขต','S',null)",[JSON.stringify([{product_id:main,sku:'SCOPE-A',product_name:'SCOPE-A',quantity:4,cost_price:10,selling_price:20}])]);
  await value("select public.tkn_v5300_receive_stock_intake($1,'TKN-B-GEN-S01',null)",[packed.history_id]);
  await value("select public.tkn_v5300_putaway_box($1,'TKN-B-GEN-S01','S-01')",[packed.history_id]);
  await value("select public.tkn_v5309_commit_box_to_waiting('TKN-B-GEN-S02',$1::jsonb,'ทดสอบขอบเขต','S',null)",[JSON.stringify([{product_id:main,sku:'SCOPE-A',product_name:'SCOPE-A',quantity:500,cost_price:10,selling_price:20}])]);
  const scope=(branch=null,pid=null,page=1,size=100,state='')=>value("select public.get_inventory_scope_v1($1,null,$2,'',$3,$4,$5)",[branch,pid,page,size,state]);
  let all=await scope();assert.equal(Number(all.summary.total_stock_quantity),41);assert.equal(Number(all.summary.in_box_quantity),4,'Box allocations are a subset of on-hand stock');assert.equal(Number(all.total),1010);
  const t1=await value('select to_jsonb(public.create_branch_transfer($1,$2,$3::jsonb,null,null))',[a,b,JSON.stringify([{product_id:main,quantity:3}])]);
  const t2=await value('select to_jsonb(public.create_branch_transfer($1,$2,$3::jsonb,null,null))',[a,b,JSON.stringify([{product_id:transit,quantity:3}])]);
  all=await scope();assert.equal(Number(all.summary.total_stock_quantity),41);assert.equal(Number(all.summary.on_hand_quantity),35);assert.equal(Number(all.summary.in_transit_quantity),6);assert.equal(Number(all.summary.stock_cost_value),385);
  const catalog=await value("select public.catalog_products_page_v1('SCOPE-TRANSIT')");assert.equal(Number(catalog.items[0].total_stock_quantity),3);assert.equal(Number(catalog.items[0].total_branch_quantity),0);assert.equal(Number(catalog.summary.out),1006);
  const exported=await value("select public.export_products_page_v1('SCOPE-TRANSIS',500)");assert.equal(Number(exported.items.find(row=>row.id===transit).total_quantity),3);
  const onlyTransit=await scope(b,transit);assert.equal(Number(onlyTransit.summary.total_stock_quantity),3);assert.equal(onlyTransit.positions.length,1,'A destination with no branch_inventory row must still be included');assert.equal(Number(onlyTransit.positions[0].on_hand_quantity),0);
  const selected=await scope(a,main);assert.equal(Number(selected.summary.total_stock_quantity),7);assert.equal(Number(selected.summary.in_box_quantity),4);assert.equal(selected.boxes.length,1);assert.equal(Number(selected.boxes[0].quantity),4,'Unreceived box snapshots must not be counted');
  assert.equal(Number((await scope(c)).summary.total_stock_quantity),7,'Inactive branch/product balances remain part of the system stock');
  const empty=await scope(null,zero);assert.equal(Number(empty.summary.total_stock_quantity),0,'Zero balances must not fall back to another scope');
  const ids=new Set();for(let page=1;page<=11;page++){const part=await scope(null,null,page);for(const row of part.items){assert.ok(!ids.has(row.id));ids.add(row.id);}}assert.equal(ids.size,1010);assert.equal((await scope(null,null,11)).items.length,10);
  assert.equal(Number((await scope(null,null,1,100,'out')).total),1006);assert.equal(Number((await scope(null,null,1,100,'low')).total),1);
  const cat=await value("select public.get_inventory_scope_v1(null,$1)",[other]);assert.equal(Number(cat.total),1);assert.equal(Number(cat.summary.total_stock_quantity),1);
  await value('select to_jsonb(public.receive_branch_transfer($1))',[t1.id]);await value('select to_jsonb(public.receive_branch_transfer($1))',[t2.id]);assert.equal(Number((await scope()).summary.total_stock_quantity),41);assert.equal(Number((await scope()).summary.in_transit_quantity),0);
  await db.exec('reset role');
  for(const [branch,amount,status,label] of [[a,100,'COMPLETED','A'],[b,200,'COMPLETED','B'],[c,50,'COMPLETED','C'],[a,999,'VOIDED','VOID']])await db.query("insert into public.sales(sale_no,branch_id,status,net_total,payment_method,created_at) values($1,$2,$3::public.sale_status,$4,'CASH','2026-01-14T05:00:00Z')",['SCOPE-SALE-'+label,branch,status,amount]);
  await db.exec('set role authenticated');
  const dashboard=await value("select public.get_dashboard_scope_v1('2026-01-14','2026-01-14')"),report=await value("select public.get_reports_range_v5_16_1('2026-01-14','2026-01-14')");assert.equal(Number(dashboard.summary.sales_range),350);assert.equal(Number(report.summary.gross_revenue),350);assert.equal(Number(dashboard.summary.total_stock_quantity),41);assert.equal(Number(dashboard.summary.total_products),1010);
  const legacy=await value("select public.get_dashboard_range_v5_13('2026-01-14','2026-01-14')");assert.equal(Number(legacy.summary.total_stock_quantity),41);
  const perBranch=await value("select public.get_dashboard_scope_v1('2026-01-14','2026-01-14',$1)",[b]);assert.equal(Number(perBranch.summary.sales_range),200);assert.equal(Number(perBranch.summary.total_stock_quantity),26);
  await db.exec('reset role');const disabled=await value("insert into auth.users(email) values('scope-inactive@example.test') returning id");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[disabled]);await db.exec('set role authenticated');await assert.rejects(()=>scope(),/PERMISSION_DENIED/);
 }finally{await db.exec('rollback;reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');}
}

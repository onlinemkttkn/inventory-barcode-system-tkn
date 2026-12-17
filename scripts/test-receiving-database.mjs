import assert from 'node:assert/strict';
export async function runReceivingDatabaseChecks(db, { owner }) {
  const value = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
  const batch = await value("select public.tkn_v5281_begin_universal_batch('JT','JT_WORKBOOK','Receiving fixture','BR001','receiving-fixture','fixture.csv')");
  await value('select public.tkn_v5281_append_universal_items($1,$2::jsonb)', [batch.batch_id, JSON.stringify([
    { source_line_key:'row2',line_no:2,source_sheet:'Scan',tracking_number:'001234',order_number:'ORD1',source_sku:'RX-001',expected_quantity:2,source_box:'ORIGIN1',product_name:'ทดสอบ',unit_cost:10,selling_price:20,category_th:'ทั่วไป',subcategory_th:'ทั่วไป',category_status:'AUTO',validation_flags:[],raw_data:{_tkn_source_product_name:'ชื่อต้นฉบับ',_tkn_tracking_aliases:['009999'],_tkn_file_review:['DUPLICATE_LINE']} },
    { source_line_key:'row3',line_no:3,source_sheet:'Scan',tracking_number:'001234',source_sku:'RX-002',expected_quantity:1,source_box:'ORIGIN1',product_name:'ทดสอบสอง',unit_cost:10,selling_price:20,category_th:'ทั่วไป',category_status:'AUTO',validation_flags:[] },
  ])]);
  const before = await value('select md5(string_agg(to_jsonb(i)::text,\'\' order by id)) from public.tkn_marketplace_import_batch_items i where batch_id=$1',[batch.batch_id]);
  for (const lookup of ['001234',' origin1 ',batch.batch_code]) {
    const rows = await value('select public.tkn_v542_receiving_source($1)',[lookup]);
    assert.equal(rows.length,2); assert.equal(rows[0].source_sheet,'Scan');assert.equal(rows[0].line_no,2);assert.equal(rows[0].source_box,'ORIGIN1');assert.equal(rows[0].source_product_name,'ชื่อต้นฉบับ');
  }
  for (const lookup of ['RX-001','ORD1','009999']) assert.equal((await value('select public.tkn_v542_receiving_source($1)',[lookup])).length,1);
  assert.deepEqual(await value("select public.tkn_v542_receiving_source(' ')"),[]);
  assert.deepEqual(await value("select public.tkn_v542_receiving_source('NOT-FOUND')"),[]);
  assert.equal(await value('select md5(string_agg(to_jsonb(i)::text,\'\' order by id)) from public.tkn_marketplace_import_batch_items i where batch_id=$1',[batch.batch_id]),before);
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await assert.rejects(()=>value("select public.tkn_v542_receiving_source('ORIGIN1')"),/AUTH_REQUIRED/);
  await db.query("select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-999999999999',false)");
  await assert.rejects(()=>value("select public.tkn_v542_receiving_source('ORIGIN1')"),/PERMISSION_DENIED/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  await db.exec('set role anon');
  await assert.rejects(()=>value("select public.tkn_v542_receiving_source('ORIGIN1')"),/permission denied/i);
  await db.exec('set role authenticated');
}

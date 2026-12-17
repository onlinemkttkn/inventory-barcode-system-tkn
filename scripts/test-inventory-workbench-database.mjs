import assert from 'node:assert/strict';
export async function runInventoryWorkbenchChecks(db,{owner}){
 await db.exec('begin');
 try {
 const one=async(sql,p=[])=>{await db.exec('savepoint inventory_case');try{const result=Object.values((await db.query(sql,p)).rows[0])[0];await db.exec('release savepoint inventory_case');return result;}catch(error){await db.exec('rollback to savepoint inventory_case; release savepoint inventory_case');throw error;}};
 const a=await one("select id from public.branches where code='BR001'"),b=await one("select id from public.branches where code='BR002'");
 await db.exec('reset role');
 const unit=await one("select id from public.units limit 1");
 const product=await one("insert into public.products(product_code,barcode,name,unit_id,is_active) values('WORK-ANCHOR','WORK-BARCODE','ทดสอบงานคลัง', $1,true) returning id",[unit]);
 await db.query("insert into public.products(product_code,barcode,name,unit_id,is_active) select 'WORK-'||lpad(n::text,5,'0'),'WB-'||n,'สินค้าหน้าท้าย '||n,$1,true from generate_series(1,1005)n",[unit]);
 await db.exec('set role authenticated');
 const page=await one("select public.inventory_adjustment_page_v1($1,'WORK-',21,50)",[b]);assert.equal(page.total,1006);assert.equal(page.items.length,6);assert.ok(page.items.every(r=>Number(r.quantity)===0));
 assert.equal((await one("select public.inventory_adjustment_page_v1($1,'WORK-ANCHOR',1,50)",[b])).items.length,1);
 assert.equal((await one("select public.inventory_adjustment_page_v1($1,'%',1,50)",[b])).items.length,0);
 await assert.rejects(()=>one("select public.inventory_adjustment_page_v1(null,'',1,50)"),/ACTIVE_BRANCH_REQUIRED/);
 const adjust=(expected,expectedMin,quantity,minimum,key='work-adjust')=>one("select public.inventory_adjust_stock_v1($1,$2,$3,$4,$5,$6,'ตรวจสอบงานคลัง',$7)",[b,product,expected,expectedMin,quantity,minimum,key]);
 const first=await adjust(0,0,20,2);assert.equal(Number(first.inventory.quantity),20);
 assert.equal((await adjust(0,0,20,2)).replayed,true);
 await assert.rejects(()=>adjust(0,0,21,2),/IDEMPOTENCY_KEY_CONFLICT/);
 await assert.rejects(()=>adjust(0,0,21,2,'work-stale-qty'),/STOCK_CHANGED/);
 await assert.rejects(()=>adjust(20,0,21,2,'work-stale-min'),/STOCK_CHANGED/);
 await assert.rejects(()=>adjust(20,2,-1,2,'work-negative'),/INVALID_STOCK_QUANTITY/);
 await assert.rejects(()=>adjust(20,2,1.0001,2,'work-precision'),/INVALID_STOCK_QUANTITY/);
 await assert.rejects(()=>adjust(20,2,'NaN',2,'work-nan'),/INVALID_STOCK_QUANTITY/);
 assert.equal(Number(await one('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[b,product])),20);
 // This product is transferred from B to A, so receiving must not be forced back to B or deduct B twice.
 const transfer=await one("select to_jsonb(public.create_branch_transfer($1,$2,$3::jsonb,'WORK-REFERENCE',null))",[b,a,JSON.stringify([{product_id:product,quantity:3}])]);
 const list=await one("select public.inventory_transfer_page_v1($1,'WORK-REFERENCE',1,50)",[a]);assert.equal(list.total,1);
 const detail=await one('select public.inventory_transfer_detail_v1($1,$2)',[transfer.id,a]);assert.equal(detail.items.length,1);assert.equal(Number(detail.items[0].quantity_sent),3);
 await assert.rejects(()=>one('select public.inventory_transfer_detail_v1($1,$2)',[transfer.id,b]),/DESTINATION_BRANCH_MISMATCH/);
 await assert.rejects(()=>one('select public.inventory_receive_transfer_v1($1,$2)',[transfer.id,b]),/DESTINATION_BRANCH_MISMATCH/);
 assert.equal((await one('select public.inventory_receive_transfer_v1($1,$2)',[transfer.id,a])).already_received,false);
 assert.equal((await one('select public.inventory_receive_transfer_v1($1,$2)',[transfer.id,a])).already_received,true);
 assert.equal(Number(await one('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[a,product])),3);
 assert.equal(Number(await one('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[b,product])),17);
 assert.equal((await one("select public.inventory_transfer_page_v1($1,'WORK-REFERENCE',1,50)",[a])).total,0);
 await db.exec('reset role');
 const box=await one("insert into public.stock_boxes(box_code) values('WORK-BOX') returning id");
 await db.query("insert into public.tkn_box_history(box_id,box_code,revision,workflow_status,total_quantity,sku_count,branch_id,closed_at,qr_payload) select $1,'WORK-BOX-'||n,n,'WAITING_STOCK',2,1,case when n=36 then $3::uuid else $2::uuid end,now()+n*interval '1 second','WORK-QR-'||n from generate_series(1,36)n",[box,a,b]);
 await db.exec('set role authenticated');
 const queue=await one("select public.inventory_hub_queue_v1(null,'WORK-BOX',2,20)");assert.equal(queue.total,36);assert.equal(queue.items.length,16);assert.equal(Number(queue.total_quantity),72);
 assert.equal((await one("select public.inventory_hub_queue_v1($1,'WORK-BOX',1,20)",[b])).total,1);
 await db.exec('set role anon');await assert.rejects(()=>one('select public.inventory_hub_queue_v1()'),/permission denied/i);await db.exec('set role authenticated');
 await db.query("select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-999999999999',false)");
 for(const sql of ["select public.inventory_hub_queue_v1()","select public.inventory_adjustment_page_v1(null)","select public.inventory_transfer_page_v1(null)","select public.inventory_receive_transfer_v1(null,null)"])await assert.rejects(()=>one(sql),/PERMISSION|บัญชี|สิทธิ์/i);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
 } finally { await db.exec('rollback'); }
}

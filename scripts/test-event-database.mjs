import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function runEventDatabaseChecks(db,{owner}){
 const value=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
 const rejects=async(fn,pattern)=>{await db.exec('savepoint event_rejection');let error;try{await fn();}catch(e){error=e;}await db.exec('rollback to event_rejection;release event_rejection');assert.ok(error,'Expected rejection');assert.match(error.message,pattern);};
 await db.exec('reset role;begin');
 try{
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  const branch=await value("select id from public.branches where code='BR001'"),category=await value('select id from public.categories limit 1'),unit=await value('select id from public.units limit 1');
  await db.query("insert into public.cashier_profiles(user_id,employee_code,pin_hash,display_name,branch_id,is_active) values($1,'EVENTDB',extensions.crypt('1234',extensions.gen_salt('bf')),'Event database',$2,true) on conflict(user_id) do update set employee_code=excluded.employee_code,pin_hash=excluded.pin_hash,is_active=true",[owner,branch]);
  const products=[];for(let n=0;n<2;n++)products.push(await value('insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values($1,$1,$1,$2,$3,5,20,true) returning id',['EVENT-TEST-'+n,category,unit]));
  for(const p of products)await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,100)',[branch,p]);
  const notAllocated=await value("insert into public.products(product_code,barcode,name,category_id,unit_id,cost_price,selling_price,is_active) values('EVENT-NOT-ALLOCATED','EVENT-NOT-ALLOCATED','สินค้าในคลังที่ไม่ได้เบิก',$1,$2,5,20,true) returning id",[category,unit]);
  await db.query('insert into public.branch_inventory(branch_id,product_id,quantity) values($1,$2,100)',[branch,notAllocated]);
  await db.exec('set role authenticated');
  const events=[],devices=[],secret='a'.repeat(64),stamp=new Date().toISOString();
  const snapshot=id=>value('select public.event_snapshot_v1($1)',[id]);
  for(let n=0;n<3;n++){
   const id=randomUUID(),device=randomUUID();devices.push(device);
   const e=await value("select public.event_create_v1($1,$2,$3,$4,current_date,current_date,'ทดสอบ')",[id,'Event '+n,branch,owner]);events.push(e);
   const items=products.map(product_id=>({product_id,quantity:10,unit_price:n===0?20:50+n,basket:'ตะกร้าคละราคา'})),request=randomUUID();
   await value('select public.event_allocate_v1($1,$2,$3)',[id,request,JSON.stringify(items)]);
   await value('select public.event_allocate_v1($1,$2,$3)',[id,request,JSON.stringify(items)]);
   assert.equal(Number((await snapshot(id)).items[0].remaining),10);
   await rejects(()=>value('select public.event_allocate_v1($1,$2,$3)',[id,request,JSON.stringify([{...items[0],quantity:11}])]),/EVENT_REQUEST_CONFLICT/);
   await rejects(()=>value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]),/EVENT_CASHIER_PIN_REQUIRED/);
   assert.equal((await value("select public.event_cashier_unlock_v1($1,'EVENTDB','1234')",[id])).ok,true);
   await value('select public.event_prepare_v1($1,$2,$3)',[id,device,secret]);
   await rejects(()=>value('select public.event_prepare_v1($1,$2,$3)',[id,randomUUID(),secret]),/EVENT_ALREADY_PREPARED/);
  }
  assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,products[0]])),70);
  const bill={id:randomUUID(),sequence:1,receipt_no:events[0].code+'-000001',sold_at:stamp,total:60,received:100,items:[{product_id:products[0],quantity:2,unit_price:20},{product_id:products[1],quantity:1,unit_price:20}]};
  const sync=(event=0,payload=bill,token=secret)=>value('select public.event_sync_bill_v1($1,$2,$3,$4)',[events[event].id,devices[event],token,JSON.stringify(payload)]);
  await rejects(()=>sync(0,bill,'b'.repeat(64)),/EVENT_DEVICE_ACCESS_DENIED/);
  const synced=await sync();assert.ok(synced.sale_id);assert.deepEqual(await sync(),synced);
  const first=await snapshot(events[0].id);assert.equal(Number(first.items.find(p=>p.product_id===products[0]).remaining),8);assert.equal(Number(first.summary.total),60);
  for(const p of products)assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,p])),70,'Selling and retrying must leave the source warehouse unchanged after allocation');
  const invalid={...bill,id:randomUUID(),sequence:2,receipt_no:events[0].code+'-000002',total:20,received:200,items:[{product_id:notAllocated,quantity:1,unit_price:20}]};
  await rejects(()=>sync(0,invalid),/INVALID_EVENT_SALE_LINE/);
  await rejects(()=>sync(0,{...invalid,id:randomUUID(),total:180,items:[{product_id:products[0],quantity:9,unit_price:20}]}),/คงเหลือไม่พอ|INSUFFICIENT/);
  assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,notAllocated])),100,'Unallocated stock must never be consumed');
  assert.equal(Number((await snapshot(events[0].id)).items.find(p=>p.product_id===products[0]).remaining),8,'Overselling must roll back the whole bill');
  for(const e of events.slice(1))assert.equal(Number((await snapshot(e.id)).items[0].remaining),10);
  await rejects(()=>sync(1),/EVENT_BILL_CONFLICT/);
  await rejects(()=>sync(0,{...bill,total:80}),/EVENT_BILL_CONFLICT/);
  await rejects(()=>sync(0,{...bill,id:randomUUID(),sequence:3}),/EVENT_SEQUENCE_MISMATCH/);
  await rejects(()=>value("select public.create_pos_sale($1,$2,0,'CASH',20)",[events[0].branch_id,JSON.stringify([{product_id:products[0],quantity:1,unit_price:20}])]),/EVENT_STOCK_RESERVED/);
  await rejects(()=>value('select public.event_close_v1($1,\'[]\')',[events[0].id]),/EVENT_FINISH_TERMINAL_FIRST/);
  await rejects(()=>value('select public.event_finish_v1($1,$2,$3,2)',[events[0].id,devices[0],secret]),/EVENT_UNSYNCED_BILLS/);
  await value('select public.event_finish_v1($1,$2,$3,1)',[events[0].id,devices[0],secret]);
  assert.deepEqual(await sync(),synced,'Retry a confirmed bill after closing the terminal');
  await rejects(()=>sync(0,{...bill,id:randomUUID(),sequence:2}),/EVENT_NOT_OPEN/);
  await rejects(()=>value('select public.event_close_v1($1,$2)',[events[0].id,JSON.stringify(first.items.map(p=>({product_id:p.product_id,returned:0,lost:0})))]),/EVENT_COUNT_MISMATCH/);
  const counts=first.items.map(p=>({product_id:p.product_id,returned:Number(p.remaining)-(p.product_id===products[0]?1:0),lost:p.product_id===products[0]?1:0}));
  const closed=await value('select public.event_close_v1($1,$2)',[events[0].id,JSON.stringify(counts)]);assert.equal(closed.event.status,'CLOSED');
  await value('select public.event_close_v1($1,$2)',[events[0].id,JSON.stringify(counts)]);
  assert.equal(Number(await value('select quantity from public.branch_inventory where branch_id=$1 and product_id=$2',[branch,products[0]])),77);
  assert.equal(Number(await value('select sum(quantity) from public.branch_inventory where product_id=$1',[products[0]])),97,'100 minus two sold and one lost');
  assert.equal(Number(await value('select net_total from public.sales where id=$1',[synced.sale_id])),60);
  await db.exec('reset role');const outsider=await value("insert into auth.users(email) values('event-outsider@example.test') returning id");await db.query("update public.profiles set is_active=true where id=$1",[outsider]);await db.query("insert into public.app_user_roles(user_id,role_id) select $1,id from public.app_roles where code='cashier'",[outsider]);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);await db.exec('set role authenticated');
  await rejects(()=>snapshot(events[1].id),/EVENT_ACCESS_DENIED/);await rejects(()=>value('select * from public.pos_event_terminals'),/permission denied/);
  assert.equal((await value('select public.event_catalog_v1()')).events.length,0);
 }finally{await db.exec('rollback;reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);await db.exec('set role authenticated');}
}

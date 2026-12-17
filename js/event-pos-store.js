// IndexedDB transactions commit the receipt, stock and cleared cart together.
const DB_NAME='tkn_event_pos_v1';
const fail=message=>{throw new Error(message);};
export const money=value=>Math.round(Number(value)*100);
export const uuid=()=>crypto.randomUUID();
function setCartQuantity(state,productId,next){
 if(!state||state.sealed||state.snapshot.event.status!=='OPEN')fail('Event นี้ยังไม่พร้อมขายหรือหยุดขายแล้ว');
 if(!state.snapshot.items.some(x=>x.product_id===productId))fail('ไม่พบสินค้าใน Event');
 if(!Number.isInteger(next)||next<0||next>state.stock[productId])fail('จำนวนเกินสต็อกที่เบิกมางาน');
 if(next)state.cart[productId]=next;else delete state.cart[productId];return state;
}
export class EventStore {
 constructor(){this.ready=new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>{r.result.createObjectStore('events',{keyPath:'id'});const b=r.result.createObjectStore('bills',{keyPath:'id'});b.createIndex('event_id','event_id');b.createIndex('event_sequence',['event_id','sequence'],{unique:true});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});this.channel=typeof BroadcastChannel==='function'?new BroadcastChannel(DB_NAME):null;}
 async all(){const db=await this.ready;return new Promise((resolve,reject)=>{const r=db.transaction('events').objectStore('events').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
 async get(id){return (await this.all()).find(e=>e.id===id);}
 async bills(id){const db=await this.ready;return new Promise((resolve,reject)=>{const r=db.transaction('bills').objectStore('bills').index('event_id').getAll(id);r.onsuccess=()=>resolve(r.result.sort((a,b)=>a.sequence-b.sequence));r.onerror=()=>reject(r.error);});}
 async change(id,fn){const db=await this.ready;return new Promise((resolve,reject)=>{const tx=db.transaction(['events','bills'],'readwrite');let result,reason;const request=tx.objectStore('events').get(id);request.onsuccess=()=>{try{const state=request.result;result=fn(state,tx);if(state)tx.objectStore('events').put(state);}catch(error){reason=error;tx.abort();}};tx.oncomplete=()=>{this.channel?.postMessage(id);resolve(result);};tx.onabort=()=>reject(reason||tx.eventReason||tx.error||new Error('บันทึกในเครื่องไม่สำเร็จ'));tx.onerror=()=>{};});}
 async prepare(snapshot,owner,device,secret){
  const id=snapshot.event.id,existing=await this.get(id);
  if(existing&&(existing.owner_id!==owner||existing.device_id!==device||existing.secret!==secret))fail('เครื่องนี้มีข้อมูล Event ของผู้ขายอื่น กรุณาส่งบิลด้วยบัญชีเดิมก่อน');
  if(!existing){const db=await this.ready;await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').add({id,owner_id:owner,device_id:device,secret,sequence:0,stock:{},cart:{},snapshot,sealed:false});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}
  return this.refresh(snapshot);
 }
 async refresh(snapshot){const id=snapshot.event.id;return this.change(id,(state,tx)=>{
  if(!state)fail('กรุณาเตรียมเครื่องขายก่อน');
  if(snapshot.terminal?.device_id!==state.device_id||snapshot.terminal?.user_id!==state.owner_id)fail('Event นี้ถูกเตรียมไว้ในเครื่องอื่น');
  if(Date.parse(snapshot.server_time)<Date.parse(state.snapshot.server_time))return state;
  const request=tx.objectStore('bills').index('event_id').getAll(id);
  request.onsuccess=()=>{try{
  const confirmed=Number(snapshot.terminal.last_sequence),stock=Object.fromEntries(snapshot.items.map(p=>[p.product_id,Number(p.remaining)]));
  for(const b of request.result){if(b.sequence<=confirmed){b.status='SYNCED';tx.objectStore('bills').put(b);}else for(const item of b.payload.items)stock[item.product_id]-=item.quantity;}
  if(Object.values(stock).some(n=>!Number.isInteger(n)||n<0))fail('สต็อกในเครื่องไม่ตรงส่วนกลาง กรุณาตรวจสอบบิลที่รอส่ง');
  state.stock=stock;state.snapshot=snapshot;state.sequence=Math.max(state.sequence,confirmed);state.last_sync=new Date().toISOString();
  if(snapshot.event.status!=='OPEN')state.sealed=true;
  tx.objectStore('events').put(state);
  }catch(error){tx.eventReason=error;tx.abort();}};
  return state;
 });}
 async add(id,productId,delta){return this.change(id,state=>setCartQuantity(state,productId,(state?.cart[productId]||0)+delta));}
 async setQuantity(id,productId,quantity){return this.change(id,state=>setCartQuantity(state,productId,quantity));}
 async clear(id){return this.change(id,state=>{state.cart={};return state;});}
 async checkout(id,received){const billId=uuid();return this.change(id,(state,tx)=>{
  if(!state||state.sealed||state.snapshot.event.status!=='OPEN')fail('Event นี้หยุดขายแล้ว');
  const items=Object.entries(state.cart).map(([product_id,quantity])=>{const p=state.snapshot.items.find(x=>x.product_id===product_id);if(!p||!Number.isInteger(quantity)||quantity<=0||quantity>state.stock[product_id])fail('จำนวนสินค้าไม่ถูกต้อง');return {product_id,quantity,unit_price:Number(p.unit_price),name:p.name,product_code:p.product_code,basket:p.basket};}).sort((a,b)=>a.product_id.localeCompare(b.product_id));
  if(!items.length)fail('กรุณาเพิ่มสินค้า');
  const cents=items.reduce((n,i)=>n+money(i.unit_price)*i.quantity,0),paid=money(received);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>99999999900||!Number.isFinite(Number(received))||Number(received)<0||Math.abs(Number(received)*100-paid)>0.00001||!Number.isSafeInteger(paid)||paid<cents||paid>99999999900)fail('เงินรับต้องไม่น้อยกว่ายอดขาย และมีทศนิยมไม่เกินสองตำแหน่ง');
  const sequence=state.sequence+1;if(sequence>999999)fail('เลขบิลเกินขอบเขตของงาน');
  const payload={id:billId,sequence,receipt_no:state.snapshot.event.code+'-'+String(sequence).padStart(6,'0'),sold_at:new Date().toISOString(),items,total:cents/100,received:paid/100};
  const bill={id:billId,event_id:id,device_id:state.device_id,sequence,status:'PENDING',payload,event_name:state.snapshot.event.name,cashier:state.cashier||'',print_status:'NOT_PRINTED'};
  for(const i of items)state.stock[i.product_id]-=i.quantity;
  state.sequence=sequence;state.cart={};tx.objectStore('bills').add(bill);return bill;
 });}
 async acknowledge(id,billId){return this.change(id,(_s,tx)=>{const r=tx.objectStore('bills').get(billId);r.onsuccess=()=>{if(r.result){r.result.status='SYNCED';tx.objectStore('bills').put(r.result);}};});}
 async printed(id,billId,status){return this.change(id,(_s,tx)=>{const r=tx.objectStore('bills').get(billId);r.onsuccess=()=>{if(r.result){r.result.print_status=status;tx.objectStore('bills').put(r.result);}};});}
 async seal(id){return this.change(id,state=>{state.sealed=true;return state;});}
 async credentials(id,owner){const state=await this.get(id);if(!state||state.owner_id!==owner)fail('ต้องใช้บัญชีผู้ขายที่เตรียมเครื่องนี้ไว้');return state;}
 async backup(owner){const events=(await this.all()).filter(e=>e.owner_id===owner);return {format:'TKN-EVENT-BACKUP-1',saved_at:new Date().toISOString(),owner_id:owner,events:await Promise.all(events.map(async e=>({id:e.id,device_id:e.device_id,event:e.snapshot.event,items:e.snapshot.items,bills:await this.bills(e.id)})))};}
 async restore(data,owner){
  if(data?.format!=='TKN-EVENT-BACKUP-1'||data.owner_id!==owner||!Array.isArray(data.events)||data.events.length>100)fail('ไฟล์สำรองหรือบัญชีผู้ขายไม่ตรง');
  for(const entry of data.events){const state=await this.credentials(entry.id,owner);if(entry.device_id!==state.device_id||!Array.isArray(entry.bills)||entry.bills.length>1000000)fail('ไฟล์นี้เป็นของเครื่องขายอื่น');
   const existing=await this.bills(entry.id),known=new Map(existing.map(b=>[b.id,b]));
   await this.change(entry.id,(s,tx)=>{for(const b of entry.bills){
    const p=b.payload;if(b.event_id!==s.id||b.device_id!==s.device_id||b.id!==p?.id||b.sequence!==p.sequence||!Number.isInteger(p.sequence)||p.sequence<=0||p.sequence>1000000||p.receipt_no!==s.snapshot.event.code+'-'+String(p.sequence).padStart(6,'0')||!Array.isArray(p.items)||!p.items.length||p.items.length>500||new Set(p.items.map(x=>x.product_id)).size!==p.items.length)fail('ข้อมูลบิลในไฟล์ไม่ถูกต้อง');
    let cents=0;for(const i of p.items){const product=s.snapshot.items.find(x=>x.product_id===i.product_id);if(!product||money(product.unit_price)!==money(i.unit_price)||!Number.isInteger(i.quantity)||i.quantity<=0)fail('รายการสินค้าในไฟล์ไม่ถูกต้อง');cents+=money(i.unit_price)*i.quantity;}
    if(!Number.isSafeInteger(cents)||cents<=0||cents>99999999900||cents!==money(p.total)||!Number.isSafeInteger(money(p.received))||money(p.received)>99999999900||money(p.received)<cents||!Number.isFinite(Date.parse(p.sold_at)))fail('ยอดบิลในไฟล์ไม่ถูกต้อง');
    if(known.has(b.id)){if(JSON.stringify(known.get(b.id).payload)!==JSON.stringify(p))fail('บิลซ้ำแต่ข้อมูลไม่ตรง');continue;}
    if(existing.some(x=>x.sequence===b.sequence))fail('เลขบิลซ้ำในเครื่อง');
    if(b.sequence>Number(s.snapshot.terminal?.last_sequence||0))for(const i of p.items){s.stock[i.product_id]-=i.quantity;if(s.stock[i.product_id]<0)fail('บิลสำรองทำให้สต็อกติดลบ กรุณาตรวจสอบ');}
    tx.objectStore('bills').add({...b,status:'PENDING'});known.set(b.id,b);existing.push(b);s.sequence=Math.max(s.sequence,b.sequence);
   }return s;});
  }
 }
}

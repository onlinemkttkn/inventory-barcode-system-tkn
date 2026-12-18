const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=value=>Number(value||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});

export class EventHistory {
 constructor({rpc,current,onChanged,message}){
  Object.assign(this,{rpc,current,onChanged,message});this.epoch=0;this.state={id:'',rows:[],next:null,loaded:false,loading:false,error:''};this.archiving=false;this.exporting=false;
  $('archiveEvent').onclick=()=>this.setArchived();
  $('reloadEventHistory').onclick=()=>this.load(true);
  $('moreEventHistory').onclick=()=>this.load(false);
  $('exportEventReport').onclick=()=>this.exportReport();
  $('serverBillHistory').onclick=event=>{const button=event.target.closest('[data-server-bill]');if(!button)return;const bill=this.state.rows.find(b=>b.id===button.dataset.serverBill);if(bill&&this.current()?.event.id===bill.event_id)document.dispatchEvent(new CustomEvent('tkn:event-history-receipt',{detail:bill}));};
 }
 reset(id=''){
  this.epoch++;this.state={id,rows:[],next:null,loaded:false,loading:false,error:''};
  $('closedEventPanel').hidden=true;
 }
 render(){
  const snapshot=this.current(),event=snapshot?.event,closed=event?.status==='CLOSED';
  $('closedEventPanel').hidden=!closed;if(!closed)return;
  if(this.state.id!==event.id)this.reset(event.id);
  $('closedEventPanel').hidden=false;
  const archived=!!event.archived_at,date=event.closed_at?new Date(event.closed_at).toLocaleString('th-TH'):'';
  window.TKNLiveUI.text($('eventArchiveNote'),(archived?'จัดเก็บงานแล้ว':'ปิดงานแล้ว')+(date?' · '+date:'')+' · เรียกดูประวัติได้ สต็อกคืนคลังแล้ว');
  $('archiveEvent').hidden=!snapshot.access?.stock_manager;
  $('archiveEvent').disabled=this.archiving||!navigator.onLine;
  window.TKNLiveUI.text($('archiveEvent'),archived?'กู้คืนจากที่จัดเก็บ':'จัดเก็บงาน');
  $('exportEventReport').disabled=this.exporting||!navigator.onLine;
  window.TKNLiveUI.html($('eventHistoryStock'),snapshot.items.map(item=>'<div class="row" data-live-key="'+esc(item.product_id)+'"><div class="info"><b>'+esc(item.name)+'</b><small>'+esc(item.product_code)+' · '+esc(item.basket)+'</small></div><div class="event-history-numbers">เบิก '+Number(item.allocated)+' · ขาย '+(Number(item.allocated)-Number(item.returned)-Number(item.lost))+' · คืน '+Number(item.returned)+' · สูญเสีย '+Number(item.lost)+'</div></div>').join('')||'<p class="empty">ไม่มีสินค้าที่เบิกในงานนี้</p>',{scope:event.id});
  this.renderBills();
  if(navigator.onLine&&!this.state.loaded&&!this.state.loading&&!this.state.error)void this.load(true);
 }
 renderBills(){
  const s=this.state;
  $('reloadEventHistory').disabled=s.loading||!navigator.onLine;
  $('moreEventHistory').hidden=!s.next;
  $('moreEventHistory').disabled=s.loading||!navigator.onLine;
  window.TKNLiveUI.text($('eventHistoryMessage'),s.error||(s.loading?'กำลังโหลดบิล…':!navigator.onLine?'เชื่อมต่ออินเทอร์เน็ตเพื่อดูบิลจากส่วนกลาง':s.loaded?'แสดง '+s.rows.length+' บิลจากส่วนกลาง':''));
  $('eventHistoryMessage').classList.toggle('error',!!s.error);
  window.TKNLiveUI.html($('serverBillHistory'),s.rows.map(bill=>'<div class="row" data-live-key="'+esc(bill.id)+'"><div class="info"><b>'+esc(bill.receipt_no)+' · ฿'+fmt(bill.payload.total)+'</b><small>'+esc(new Date(bill.sold_at).toLocaleString('th-TH'))+' · '+esc(bill.cashier||'')+'</small></div><button type="button" class="ghost" data-server-bill="'+esc(bill.id)+'">ดูบิล</button></div>').join('')||(s.loaded?'<p class="empty">ไม่มีบิลที่ส่งเข้าส่วนกลางสำหรับงานนี้</p>':''),{scope:s.id});
 }
 async page(id,before,limit=50){
  const data=await this.rpc('event_bill_history_v1',{p_event_id:id,p_before_sequence:before,p_limit:limit});
  if(data?.event_id!==id||!Array.isArray(data.bills)||data.bills.some(b=>b.event_id!==id||!b.id||!b.payload)||data.next_before!=null&&(!Number.isInteger(data.next_before)||data.next_before<1||before!=null&&data.next_before>=before))throw new Error('ข้อมูลประวัติบิลไม่สมบูรณ์ กรุณาโหลดใหม่');
  return data;
 }
 async load(reset){
  const event=this.current()?.event;if(event?.status!=='CLOSED'||this.state.loading)return;
  if(!navigator.onLine){this.renderBills();return;}
  if(this.state.id!==event.id)this.reset(event.id);
  const s=this.state,epoch=this.epoch,id=event.id,before=reset?null:s.next;
  if(!reset&&!before)return;
  s.loading=true;s.error='';this.renderBills();
  try{
   const data=await this.page(id,before);
   if(epoch!==this.epoch||this.current()?.event.id!==id)return;
   s.rows=[...new Map([...(reset?[]:s.rows),...data.bills].map(b=>[b.id,b])).values()];s.next=data.next_before;s.loaded=true;
  }catch(error){if(epoch===this.epoch&&this.current()?.event.id===id)s.error=error.message||'โหลดบิลไม่สำเร็จ กรุณาลองใหม่';}
  finally{if(epoch===this.epoch&&this.current()?.event.id===id){s.loading=false;this.renderBills();}}
 }
 async setArchived(){
  const snapshot=this.current();if(this.archiving||snapshot?.event.status!=='CLOSED'||!snapshot.access?.stock_manager)return;
  const id=snapshot.event.id,archived=!snapshot.event.archived_at;
  if(!confirm(archived?'จัดเก็บงานนี้ไว้ในรายการ “จัดเก็บแล้ว” หรือไม่? ยังดูบิลและกู้คืนประวัติได้':'กู้คืนงานนี้กลับรายการ “จบงานแล้ว” หรือไม่?'))return;
  this.archiving=true;this.render();let committed=false;
  try{const next=await this.rpc('event_set_archived_v1',{p_event_id:id,p_archived:archived});committed=true;await this.onChanged(next);this.message(archived?'จัดเก็บงานแล้ว เรียกดูได้ที่ “จัดเก็บแล้ว”':'กู้คืนประวัติงานแล้ว อยู่ในรายการ “จบงานแล้ว”');}
  catch(error){this.message(committed?'บันทึกแล้ว แต่ยังอัปเดตรายการไม่ได้ กรุณากดอัปเดตงาน':error,'error');}
  finally{this.archiving=false;this.render();}
 }
 async exportReport(){
  const snapshot=this.current();if(this.exporting||snapshot?.event.status!=='CLOSED')return;
  const id=snapshot.event.id,epoch=this.epoch;this.exporting=true;this.render();
  try{
   const bills=[];let before=null;
   do{const data=await this.page(id,before,500);if(epoch!==this.epoch||this.current()?.event.id!==id)throw new Error('เปลี่ยนงานแล้ว กรุณาดาวน์โหลดจากงานที่ต้องการอีกครั้ง');bills.push(...data.bills);before=data.next_before;}while(before);
   if(new Set(bills.map(b=>b.id)).size!==bills.length||bills.length!==Number(snapshot.summary.bills))throw new Error('จำนวนบิลยังไม่ครบ กรุณาอัปเดตงานแล้วดาวน์โหลดอีกครั้ง');
   const report={format:'TKN-EVENT-REPORT-1',app_version:globalThis.TKN_APP_VERSION,saved_at:new Date().toISOString(),event:snapshot.event,summary:snapshot.summary,items:snapshot.items,bills};
   const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='TKN-Event-Report-'+snapshot.event.code.replace(/[^A-Za-z0-9_-]/g,'')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   this.message('ดาวน์โหลดข้อมูลงานและบิล '+bills.length+' รายการแล้ว');
  }catch(error){this.message(error,'error');}
  finally{this.exporting=false;this.render();}
 }
}

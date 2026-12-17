(() => {
 'use strict';
 const ids=['supplierCode','supplierName','contactName','phone','email','taxId','paymentTerms','address','notes','formMessage','search','searchBtn','body','message'];
 const E=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)]));E.form=document.getElementById('supplierForm');
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>Number(v||0).toLocaleString('th-TH',{style:'currency',currency:'THB'});
 let ready=false,busy=false,pending=null,storageKey='';
 const fieldMap={supplierCode:'supplier_code',supplierName:'supplier_name',contactName:'contact_name',phone:'phone',email:'email',taxId:'tax_id',paymentTerms:'payment_terms_days',address:'address',notes:'notes'};
 const formStatus=(text,type='')=>{E.formMessage.textContent=text;E.formMessage.className='msg '+type;};
 function lock(){E.form.querySelectorAll('input,textarea').forEach(node=>node.disabled=busy||!!pending);const b=E.form.querySelector('button');b.disabled=busy||!ready;b.textContent=pending?'ตรวจผล / ส่งซ้ำ':'บันทึกผู้จำหน่าย';}
 const list=TKNRecordPages.create({kind:'suppliers',host:E.body,message:E.message,parameters:()=>({p_search:E.search.value.trim()}),render:rows=>{E.body.innerHTML=rows.map(x=>'<tr><td>'+esc(x.supplier_code)+'</td><td>'+esc(x.supplier_name)+'</td><td>'+esc(x.contact_name||'-')+'</td><td>'+esc(x.phone||'-')+'</td><td>'+Number(x.payment_terms_days||0)+' วัน</td><td>'+Number(x.total_purchase_orders||0)+'</td><td>'+money(x.total_purchase_value)+'</td><td>'+(x.is_active?'ใช้งาน':'ปิด')+'</td></tr>').join('')||'<tr><td colspan="8">ไม่พบผู้จำหน่าย</td></tr>';}});
 E.form.onsubmit=async event=>{
  event.preventDefault();if(busy||!ready)return;
  if(!pending){
   if(!E.form.reportValidity())return;
   const payload=Object.fromEntries(Object.entries(fieldMap).map(([id,key])=>[key,E[id].value.trim()||null]));payload.payment_terms_days=Number(E.paymentTerms.value);
   if(!payload.supplier_code||!payload.supplier_name||!Number.isInteger(payload.payment_terms_days)||payload.payment_terms_days<0||payload.payment_terms_days>3650)return formStatus('ตรวจรหัส ชื่อ และเครดิตเทอม 0–3650 วัน','error');
   pending={payload,key:'supplier:'+crypto.randomUUID()};try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch(_){}
  }
  busy=true;lock();formStatus('กำลังบันทึกผู้จำหน่าย…');
  try{
   const {error}=await supabaseClient.rpc('create_supplier_safe_v1',{p_payload:pending.payload,p_idempotency_key:pending.key});if(error)throw error;
   pending=null;sessionStorage.removeItem(storageKey);E.form.reset();formStatus('บันทึกผู้จำหน่ายเรียบร้อย','ok');await list.load({reset:true});
  }catch(error){
   const definite=/INVALID_|SUPPLIER_|IDEMPOTENCY|duplicate key|23505|PERMISSION|สิทธิ์/.test(error.message||'');if(definite){pending=null;sessionStorage.removeItem(storageKey);}
   formStatus((error.message||'บันทึกไม่สำเร็จ')+(definite?'':' · ยังไม่ยืนยันผล กดตรวจผล / ส่งซ้ำเพื่อใช้รายการเดิม'),'error');
  }finally{busy=false;lock();}
 };
 E.searchBtn.onclick=()=>list.load({reset:true});E.search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();list.load({reset:true});}};
 (async()=>{const access=await TKNAuthGuard.requireAccess('purchasing.manage');if(!access)return;storageKey='tkn_supplier_pending_v544:'+access.user_id;try{pending=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(pending)for(const [id,key] of Object.entries(fieldMap))E[id].value=pending.payload[key]??'';}catch(_){pending=null;}ready=true;lock();await list.load();TKNAuthGuard.ready();})().catch(error=>TKNAuthGuard.fail(error,()=>location.reload()));
})();

(() => {
  'use strict';
  const W=window.TKNInventoryWorkbench, E=Object.fromEntries(['branch','search','loadBtn','body','message'].map(id=>[id,document.getElementById(id)]));
  const state={page:1,size:50,total:0,rows:[],scope:'',query:'',epoch:0,valid:false,loading:false,background:false,saving:false,canAdjust:false,ready:false,drafts:new Map(),pending:new Map(),storageKey:''};
  const key=row=>row.branch_id+':'+row.product_id;
  const persist=()=>{try{sessionStorage.setItem(state.storageKey,JSON.stringify([...state.pending]));}catch(_){}};
  const status=(text,type='')=>W.message(E.message,text,type);
  function controls(){
    E.branch.disabled=state.saving;E.loadBtn.disabled=state.saving||state.loading;E.search.disabled=state.saving;
    W.pager('adjust',state.page,state.total,state.size,state.loading||state.saving);
    E.body.querySelectorAll('tr[data-product]').forEach(tr=>{
      const row=state.rows.find(row=>row.product_id===tr.dataset.product),pending=row&&state.pending.has(key(row));
      tr.querySelectorAll('input').forEach(input=>input.disabled=!state.canAdjust||state.saving||(state.loading&&!state.background)||!state.valid||pending);
      const save=tr.querySelector('button');if(save){save.disabled=!state.canAdjust||state.saving||state.loading||!state.valid;save.textContent=!state.canAdjust?'ดูอย่างเดียว':pending?'ตรวจผล / ส่งซ้ำ':'บันทึก';}
    });
  }
  function render(){
    W.html(E.body,state.rows.map(row=>{
      const draft=state.pending.get(key(row))?.draft||state.drafts.get(key(row))||{quantity:row.quantity,minimum:row.minimum_stock,reason:''};
      return '<tr data-live-key="adjust:'+W.esc(key(row))+'" data-product="'+W.esc(row.product_id)+'"><td data-label="รหัส">'+W.esc(row.product_code)+'</td><td data-label="สินค้า">'+W.esc(row.product_name)+'</td><td data-label="คงเหลือ">'+W.number(row.quantity)+'</td><td data-label="ขั้นต่ำ">'+W.number(row.minimum_stock)+'</td><td data-label="ยอดใหม่"><input aria-label="ยอดใหม่ '+W.esc(row.product_code)+'" data-field="quantity" type="number" min="0" step="0.001" inputmode="decimal" value="'+W.esc(draft.quantity)+'"></td><td data-label="ขั้นต่ำใหม่"><input aria-label="ขั้นต่ำใหม่ '+W.esc(row.product_code)+'" data-field="minimum" type="number" min="0" step="0.001" inputmode="decimal" value="'+W.esc(draft.minimum)+'"></td><td data-label="เหตุผล"><input aria-label="เหตุผล '+W.esc(row.product_code)+'" data-field="reason" placeholder="เหตุผลอย่างน้อย 5 ตัวอักษร" value="'+W.esc(draft.reason)+'"></td><td data-label="บันทึก"><button type="button" class="btn primary" data-save="'+W.esc(row.product_id)+'">บันทึก</button></td></tr>';
    }).join('')||'<tr><td colspan="8">ไม่พบสินค้าตามคำค้น</td></tr>',state.scope+'|'+state.query+'|'+state.page,{preserveDrafts:false});
    controls();
  }
  async function load({quiet=false}={}){
    if(!state.ready||state.saving||!E.branch.value)return;
    const epoch=++state.epoch,branch=E.branch.value,query=quiet?state.query:E.search.value.trim(),page=state.page;
    state.loading=true;state.background=quiet;if(!quiet)state.valid=false;controls();
    if(!quiet)status('กำลังโหลดสินค้า…');
    if(state.scope!==branch){state.rows=[];state.scope=branch;render();}
    try{
      const {data,error}=await supabaseClient.rpc('inventory_adjustment_page_v1',{p_branch_id:branch,p_search:query,p_page:page,p_page_size:state.size});
      if(epoch!==state.epoch)return;if(error)throw error;
      if(data.total>0&&(page-1)*state.size>=data.total){state.page=Math.ceil(data.total/state.size);state.loading=false;return load({quiet});}
      state.rows=data.items||[];state.total=Number(data.total||0);if(!state.total)state.page=1;state.scope=branch;state.query=query;state.valid=true;render();
      if(!quiet)status('พบ '+W.number(state.total)+' รายการ'+(state.canAdjust?' · ปรับเฉพาะสาขาที่เลือก':' · ดูอย่างเดียว ไม่มีสิทธิ์ปรับสต็อก'));
    }catch(error){if(epoch===state.epoch){state.valid=false;state.rows=[];state.total=0;render();status(W.error(error),'error');}}
    finally{if(epoch===state.epoch){state.loading=false;controls();}}
  }
  function draftFor(row){return state.drafts.get(key(row))||{quantity:String(row.quantity),minimum:String(row.minimum_stock),reason:'',expected:Number(row.quantity),expectedMinimum:Number(row.minimum_stock)};}
  async function save(id){
    if(!state.canAdjust||state.saving||state.loading||!state.valid||state.scope!==E.branch.value)return;
    const row=state.rows.find(row=>row.product_id===id);if(!row)return;
    const identity=key(row);let pending=state.pending.get(identity);
    if(!pending){
      const draft=draftFor(row),quantity=Number(draft.quantity),minimum=Number(draft.minimum),reason=String(draft.reason).trim();
      if(String(draft.quantity).trim()===''||String(draft.minimum).trim()===''||!Number.isFinite(quantity)||!Number.isFinite(minimum)||Math.min(quantity,minimum)<0||Math.abs(quantity*1000-Math.round(quantity*1000))>1e-6||Math.abs(minimum*1000-Math.round(minimum*1000))>1e-6)return status('ยอดใหม่และขั้นต่ำต้องไม่น้อยกว่า 0 และมีทศนิยมไม่เกิน 3 ตำแหน่ง','error');
      if(reason.length<5)return status('กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร','error');
      pending={draft,parameters:{p_branch_id:row.branch_id,p_product_id:row.product_id,p_expected_quantity:draft.expected,p_expected_minimum:draft.expectedMinimum,p_quantity:quantity,p_minimum_stock:minimum,p_reason:reason,p_idempotency_key:'adjust-v543:'+crypto.randomUUID()}};
      state.pending.set(identity,pending);persist();
    }
    state.saving=true;controls();status('กำลังตรวจสอบและปรับสต็อก…');
    try{
      const {error}=await supabaseClient.rpc('inventory_adjust_stock_v1',pending.parameters);if(error)throw error;
      state.pending.delete(identity);state.drafts.delete(identity);persist();state.saving=false;await load({quiet:true});
      status(state.valid?'ปรับสต็อกและบันทึกประวัติแล้ว':'บันทึกแล้ว แต่โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณาโหลดอีกครั้ง',state.valid?'ok':'error');
    }catch(error){
      const known=/STOCK_CHANGED|INVALID_|REASON_|ACTIVE_|PERMISSION|IDEMPOTENCY_KEY_CONFLICT/.test(error.message||'');
      if(known){state.pending.delete(identity);persist();}
      if(/STOCK_CHANGED/.test(error.message||'')){state.drafts.delete(identity);state.valid=false;}
      status(W.error(error)+(known?'':' · ยังไม่ยืนยันผล กดตรวจผล / ส่งซ้ำเพื่อใช้รายการเดิม'), 'error');
    }finally{state.saving=false;controls();}
  }
  E.body.addEventListener('input',event=>{const input=event.target.closest('[data-field]'),tr=input?.closest('[data-product]'),row=tr&&state.rows.find(row=>row.product_id===tr.dataset.product);if(!row||state.pending.has(key(row)))return;const draft={...draftFor(row),[input.dataset.field]:input.value};state.drafts.set(key(row),draft);});
  E.body.addEventListener('click',event=>{const button=event.target.closest('[data-save]');if(button)save(button.dataset.save);});
  E.loadBtn.onclick=()=>load();E.search.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();state.page=1;load();}};
  E.branch.onchange=()=>{state.page=1;window.TKNInventoryWorkspace?.setBranch(E.branch.selectedOptions[0]?.textContent,E.branch.value);load();};
  document.getElementById('adjustPrev').onclick=()=>{state.page--;load();};document.getElementById('adjustNext').onclick=()=>{state.page++;load();};
  (async()=>{
    const access=await TKNAuthGuard.requireAccess('inventory.view');if(!access)return;
    state.canAdjust=(access.permissions||[]).includes('inventory.adjust');state.storageKey='tkn_adjust_pending_v543:'+access.user_id;
    try{state.pending=new Map(JSON.parse(sessionStorage.getItem(state.storageKey)||'[]'));}catch(_){}
    const {data,error}=await supabaseClient.from('branches').select('id,code,name').eq('is_active',true).order('sort_order').order('code');if(error)throw error;
    E.branch.innerHTML=(data||[]).map(row=>'<option value="'+W.esc(row.id)+'">'+W.esc(row.name)+'</option>').join('');
    const selected=[window.TKNInventoryWorkspace?.getBranchId(),access.branch_id].find(id=>[...E.branch.options].some(option=>option.value===id));if(selected)E.branch.value=selected;
    state.ready=true;await load();TKNAuthGuard.ready();if(!E.branch.value)status('ไม่พบสาขาที่เปิดใช้งาน','error');
    W.watch(['branch_inventory'],()=>load({quiet:true}));
  })().catch(error=>{status(W.error(error),'error');TKNAuthGuard.fail(error,()=>location.reload());});
  window.TKNInventoryAdjust=Object.freeze({reload:load});
})();

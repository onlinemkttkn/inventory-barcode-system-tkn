(() => {
  'use strict';
  const W=TKNInventoryWorkbench,$=id=>document.getElementById(id),state={ready:false,page:1,total:0,epoch:0,loading:false,scope:'',permissions:new Set()};
  function branch(){return TKNInventoryWorkspace.getBranchId()||null;}
  async function loadIntake({quiet=false}={}){
    if(!state.ready)return;
    const epoch=++state.epoch,scope=branch(),query=$('hubSearch').value.trim();state.loading=true;
    $('hubReload').disabled=true;W.pager('hub',state.page,state.total,20,true);
    if(!quiet)$('hubIntakeState').textContent='กำลังตรวจคิวรอรับ…';
    try{
      const {data,error}=await supabaseClient.rpc('inventory_hub_queue_v1',{p_branch_id:scope,p_search:query,p_page:state.page,p_page_size:20});if(epoch!==state.epoch)return;if(error)throw error;
      if(data.total>0&&(state.page-1)*20>=data.total){state.page=Math.ceil(data.total/20);return loadIntake({quiet});}
      state.total=Number(data.total||0);if(!state.total)state.page=1;$('hubWaitingCount').textContent=W.number(state.total)+' กล่องรอรับ';
      $('hubIntakeState').textContent='พบ '+W.number(state.total)+' กล่อง · '+W.number(data.total_quantity)+' ชิ้น · '+(scope?TKNInventoryWorkspace.getBranchLabel():'ทุกสาขา');
      const canReceive=state.permissions.has('inventory.receive');
      $('hubIntakeOpen')?.toggleAttribute('hidden',!canReceive);
      W.html($('hubIntakeRows'),(data.items||[]).map(row=>'<tr data-live-key="hub:'+W.esc(row.history_id)+'"><td>'+W.esc(row.closed_at?new Date(row.closed_at).toLocaleString('th-TH'):'-')+'</td><td><b>'+W.esc(row.box_code)+'</b></td><td>'+W.number(row.sku_count)+' SKU · '+W.number(row.total_quantity)+' ชิ้น</td><td>'+W.esc(row.branch_name||'ยังไม่ระบุสาขา')+'<small>'+W.esc(row.location_text||'')+'</small></td><td>'+(canReceive?'<a href="./stock-intake.html?scan='+encodeURIComponent(row.box_code)+'">ตรวจรับ</a>':'ดูอย่างเดียว')+'</td></tr>').join('')||'<tr><td colspan="5">ไม่มีกล่องรอรับตามเงื่อนไข</td></tr>',String(scope)+'|'+query+'|'+state.page);
    }catch(error){if(epoch===state.epoch){$('hubWaitingCount').textContent='ตรวจคิวไม่สำเร็จ';$('hubIntakeState').textContent=W.error(error);W.html($('hubIntakeRows'),'<tr><td colspan="5">โหลดคิวไม่สำเร็จ กดอัปเดตเพื่อลองใหม่</td></tr>','error');}}
    finally{if(epoch===state.epoch){state.loading=false;$('hubReload').disabled=false;W.pager('hub',state.page,state.total,20,false);}}
  }
  $('hubReload').onclick=()=>{state.page=1;loadIntake();};$('hubSearch').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();state.page=1;loadIntake();}};
  $('hubPrev').onclick=()=>{state.page--;loadIntake();};$('hubNext').onclick=()=>{state.page++;loadIntake();};
  window.addEventListener('tkn:inventory-branch-change',()=>{state.page=1;loadIntake();});
  window.addEventListener('tkn:inventory-hub-ready',event=>{if(state.ready)return;state.permissions=new Set(event.detail?.permissions||[]);state.ready=true;loadIntake();W.watch(['tkn_box_history','tkn_box_stock_intake_ledger'],()=>loadIntake({quiet:true}));});
  window.TKNInventoryFlowV5312={reload:loadIntake};
})();

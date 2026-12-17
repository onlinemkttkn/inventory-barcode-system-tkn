(() => {
  'use strict';
  const W=TKNInventoryWorkbench,E=Object.fromEntries(['branch','load','body','message','transferSearch','transferDetail','transferDetailSummary','transferDetailItems','transferDetailMessage','transferCountConfirmed','confirmTransferReceipt'].map(id=>[id,document.getElementById(id)]));
  const state={ready:false,page:1,total:0,rows:[],epoch:0,detailEpoch:0,loading:false,receiving:false,detail:null,detailLoading:false,uncertain:false};
  const status=(text,type='')=>W.message(E.message,text,type);
  function controls(){
    E.branch.disabled=state.receiving||E.transferDetail.open;E.load.disabled=state.loading||state.receiving;E.transferSearch.disabled=state.receiving;
    E.confirmTransferReceipt.disabled=state.receiving||state.detailLoading||!state.detail||state.detail.document.status!=='IN_TRANSIT'||!E.transferCountConfirmed.checked;
    E.confirmTransferReceipt.textContent=state.uncertain?'ตรวจผล / ลองรับซ้ำ':'ยืนยันรับเข้าสาขานี้';
    E.transferCountConfirmed.disabled=state.receiving;
    document.getElementById('closeTransferDetail').disabled=state.receiving;document.getElementById('cancelTransferDetail').disabled=state.receiving;
    W.pager('transfer',state.page,state.total,50,state.loading||state.receiving);
    E.body.querySelectorAll('[data-detail]').forEach(button=>button.disabled=state.receiving||state.loading);
  }
  async function loadTransfers({quiet=false}={}){
    if(!state.ready||state.receiving||!E.branch.value)return;
    const epoch=++state.epoch,branch=E.branch.value,query=E.transferSearch.value.trim();state.loading=true;controls();if(!quiet)status('กำลังโหลดใบโอน…');
    try{
      const {data,error}=await supabaseClient.rpc('inventory_transfer_page_v1',{p_destination_branch_id:branch,p_search:query,p_page:state.page,p_page_size:50});if(epoch!==state.epoch)return;if(error)throw error;
      if(data.total>0&&(state.page-1)*50>=data.total){state.page=Math.ceil(data.total/50);return loadTransfers({quiet});}
      state.rows=data.items||[];state.total=Number(data.total||0);if(!state.total)state.page=1;
      W.html(E.body,state.rows.map(row=>'<tr data-live-key="transfer:'+W.esc(row.id)+'"><td data-label="เลขใบโอน">'+W.esc(row.transfer_no)+'</td><td data-label="ต้นทาง">'+W.esc(row.source_branch_name)+'</td><td data-label="รายการ">'+W.number(row.total_lines)+' SKU</td><td data-label="จำนวน">'+W.number(row.total_quantity)+'</td><td data-label="วันที่ส่ง">'+W.esc(row.sent_at?new Date(row.sent_at).toLocaleString('th-TH'):'-')+'</td><td data-label="ตรวจรับ"><button type="button" class="btn success" data-detail="'+W.esc(row.id)+'">ตรวจรายการ / รับโอน</button></td></tr>').join('')||'<tr><td colspan="6">ไม่มีใบโอนรอรับตามเงื่อนไข</td></tr>',branch+'|'+query+'|'+state.page);
      if(!quiet)status('พบ '+W.number(state.total)+' ใบโอนรอรับ · '+E.branch.selectedOptions[0].textContent);
    }catch(error){if(epoch===state.epoch){state.rows=[];state.total=0;W.html(E.body,'<tr><td colspan="6">โหลดรายการไม่สำเร็จ กรุณาลองใหม่</td></tr>','error');status(W.error(error),'error');}}
    finally{if(epoch===state.epoch){state.loading=false;controls();}}
  }
  async function detail(id,{open=false}={}){
    const epoch=++state.detailEpoch,branch=E.branch.value;state.detailLoading=true;state.detail=null;E.transferCountConfirmed.checked=false;
    if(open){E.transferDetailSummary.textContent='กำลังโหลดรายละเอียด…';W.html(E.transferDetailItems,'<p>กำลังโหลดสินค้า…</p>','loading:'+epoch);E.transferDetailMessage.textContent='';E.transferDetail.showModal();}
    controls();
    try{
      const {data,error}=await supabaseClient.rpc('inventory_transfer_detail_v1',{p_transfer_id:id,p_destination_branch_id:branch});if(epoch!==state.detailEpoch||!E.transferDetail.open)return;if(error)throw error;
      state.detail=data;E.transferDetailSummary.textContent=data.document.transfer_no+' · '+data.document.source_branch_name+' → '+data.document.destination_branch_name+' · '+(data.document.status==='IN_TRANSIT'?'รอรับ':'สถานะ '+data.document.status);
      W.html(E.transferDetailItems,'<table><thead><tr><th>SKU</th><th>สินค้า</th><th>ส่ง</th><th>รับแล้ว</th></tr></thead><tbody>'+data.items.map(row=>'<tr data-live-key="transfer-item:'+W.esc(row.product_id)+'"><td data-label="รหัส">'+W.esc(row.product_code)+'</td><td data-label="สินค้า">'+W.esc(row.product_name)+'</td><td data-label="จำนวนส่ง">'+W.number(row.quantity_sent)+'</td><td data-label="รับแล้ว">'+W.number(row.quantity_received)+'</td></tr>').join('')+'</tbody></table>',id);
      if(data.document.status!=='IN_TRANSIT')W.message(E.transferDetailMessage,'ใบโอนนี้ไม่ได้อยู่ในสถานะรอรับแล้ว กรุณาปิดและอัปเดตรายการ','error');
    }catch(error){if(epoch===state.detailEpoch)W.message(E.transferDetailMessage,W.error(error),'error');}
    finally{if(epoch===state.detailEpoch){state.detailLoading=false;controls();}}
  }
  async function receive(){
    if(state.receiving||!state.detail||state.detailLoading||!E.transferCountConfirmed.checked||state.detail.document.status!=='IN_TRANSIT')return;
    const documentRow=state.detail.document;state.receiving=true;controls();W.message(E.transferDetailMessage,'กำลังยืนยันรับสินค้า…');
    try{
      const {data,error}=await supabaseClient.rpc('inventory_receive_transfer_v1',{p_transfer_id:documentRow.id,p_destination_branch_id:documentRow.destination_branch_id});if(error)throw error;
      state.receiving=false;state.uncertain=false;E.transferDetail.close();await loadTransfers({quiet:true});status((data.already_received?'ใบโอนนี้รับเรียบร้อยแล้ว ไม่เพิ่มสต็อกซ้ำ: ':'รับสินค้าเรียบร้อย: ')+documentRow.transfer_no,'ok');
    }catch(error){state.uncertain=true;W.message(E.transferDetailMessage,W.error(error)+' · ตรวจยอดก่อน หรือกดลองรับซ้ำ ระบบรับใบเดิมได้ครั้งเดียว','error');}
    finally{state.receiving=false;controls();}
  }
  E.body.onclick=event=>{const button=event.target.closest('[data-detail]');if(!button||state.loading||state.receiving)return;state.uncertain=false;detail(button.dataset.detail,{open:true});};
  E.load.onclick=()=>loadTransfers();E.branch.onchange=()=>{state.page=1;window.TKNInventoryWorkspace?.setBranch(E.branch.selectedOptions[0]?.textContent,E.branch.value);loadTransfers();};
  E.transferSearch.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();state.page=1;loadTransfers();}};
  document.getElementById('transferPrev').onclick=()=>{state.page--;loadTransfers();};document.getElementById('transferNext').onclick=()=>{state.page++;loadTransfers();};
  for(const id of ['closeTransferDetail','cancelTransferDetail'])document.getElementById(id).onclick=()=>{if(!state.receiving)E.transferDetail.close();};
  E.transferDetail.addEventListener('cancel',event=>{if(state.receiving)event.preventDefault();});E.transferDetail.addEventListener('close',()=>{state.detailEpoch++;state.detail=null;controls();});
  E.transferCountConfirmed.onchange=controls;E.confirmTransferReceipt.onclick=receive;
  (async()=>{
    const access=await TKNAuthGuard.requireAccess('inventory.transfer');if(!access)return;
    const rows=await branches();E.branch.innerHTML=rows.map(row=>'<option value="'+W.esc(row.id)+'">'+W.esc(row.name)+'</option>').join('');
    const selected=[window.TKNInventoryWorkspace?.getBranchId(),access.branch_id].find(id=>[...E.branch.options].some(option=>option.value===id));if(selected)E.branch.value=selected;
    state.ready=true;await loadTransfers();TKNAuthGuard.ready();if(!E.branch.value)status('ไม่พบสาขาปลายทางที่เปิดใช้งาน','error');
    W.watch(['transfer_documents'],()=>loadTransfers({quiet:true}));
  })().catch(error=>{status(W.error(error),'error');TKNAuthGuard.fail(error,()=>location.reload());});
})();

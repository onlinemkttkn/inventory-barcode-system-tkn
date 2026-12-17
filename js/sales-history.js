(() => {
 'use strict';
 const E=Object.fromEntries(['branch','status','search','refresh','body','message'].map(id=>[id,document.getElementById(id)]));
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>Number(v||0).toLocaleString('th-TH',{style:'currency',currency:'THB'});
 const list=TKNRecordPages.create({kind:'sales',host:E.body,message:E.message,parameters:()=>({p_search:E.search.value.trim(),p_branch_id:E.branch.value||null,p_status:E.status.value}),render:rows=>{
  E.body.innerHTML=rows.map(x=>'<tr><td>'+esc(x.created_at?new Date(x.created_at).toLocaleString('th-TH'):'-')+'</td><td>'+esc(x.sale_no)+'</td><td>'+esc(x.branch_name)+'</td><td>'+esc(({COMPLETED:'สำเร็จ',VOIDED:'ยกเลิก',CANCELLED:'ยกเลิก',RETURNED:'คืนสินค้า',PARTIAL_RETURN:'คืนบางส่วน',DRAFT:'ร่าง'})[x.status]||x.status)+'</td><td>'+Number(x.total_lines||0)+'</td><td>'+Number(x.total_quantity||0)+'</td><td>'+money(x.net_total)+'</td><td>'+esc(x.payment_method)+'</td><td>'+esc(x.created_by_name||x.created_by_email||'-')+'</td><td><a class="btn secondary" href="./receipt.html?sale_no='+encodeURIComponent(x.sale_no)+'">พิมพ์</a></td></tr>').join('')||'<tr><td colspan="10">ไม่พบรายการขาย</td></tr>';
 }});
 E.refresh.onclick=()=>list.load({reset:true});E.branch.onchange=()=>list.load({reset:true});E.status.onchange=()=>list.load({reset:true});E.search.oninput=list.search;
 (async()=>{const access=await TKNAuthGuard.requireAccess();if(!access)return;if(!(access.permissions||[]).some(p=>['pos.search_bill','bill.view'].includes(p)))return location.replace(access.landing_page||'./dashboard.html');const {data,error}=await supabaseClient.from('branches').select('id,code,name').eq('is_active',true).order('sort_order');if(error)throw error;E.branch.innerHTML='<option value="">ทุกสาขา</option>'+(data||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.code)+' — '+esc(x.name)+'</option>').join('');await list.load();TKNAuthGuard.ready();})().catch(error=>TKNAuthGuard.fail(error,()=>location.reload()));
})();

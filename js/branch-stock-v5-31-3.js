(() => {
 'use strict';
 const E=Object.fromEntries(['branch','search','body','message','stockScopeSummary','stockState','stockPrevious','stockNext','stockPage'].map(id=>[id,document.getElementById(id)]));
 const params=new URLSearchParams(location.search),size=100;let page=1,total=0,requestId=0,timer;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
 const qty=value=>Number(value||0).toLocaleString('th-TH',{maximumFractionDigits:3});
 function message(text,type=''){E.message.textContent=text;E.message.className='msg '+type;}
 function paging(busy=false){E.stockPrevious.disabled=busy||page<=1;E.stockNext.disabled=busy||page*size>=total;E.stockPage.textContent='หน้า '+page+' / '+Math.max(1,Math.ceil(total/size));}
 async function load(){
  const request=++requestId;message('กำลังโหลดสต็อก...');paging(true);E.body.innerHTML='<tr><td colspan="5">กำลังโหลด...</td></tr>';
  try{
   const {data,error}=await supabaseClient.rpc('get_inventory_scope_v1',{p_branch_id:E.branch.value||null,p_category_id:params.get('category')||null,p_search:E.search.value.trim(),p_page:page,p_page_size:size,p_stock_state:E.stockState.value});
   if(request!==requestId)return;if(error)throw error;
   total=Number(data?.total||0);const items=data?.items||[],summary=data?.summary||{},scope=data?.scope?.label||'ทุกสาขา (รวมทุกที่)';
   E.stockScopeSummary.textContent=scope+' · สต็อกรวม '+qty(summary.total_stock_quantity)+' · คงอยู่ตามสาขา '+qty(summary.on_hand_quantity)+' · ระหว่างโอน '+qty(summary.in_transit_quantity)+' (รวมในยอดแล้ว)';
   E.body.innerHTML=items.map(row=>'<tr><td>'+esc(row.product_code)+'</td><td>'+esc(row.product_name)+'</td><td>'+esc(row.barcode||'-')+'</td><td><b>'+qty(row.total_quantity)+'</b><small style="display:block">คงอยู่ '+qty(row.on_hand_quantity)+' · ระหว่างโอน '+qty(row.in_transit_quantity)+'</small></td><td>'+esc(row.unit_name||'-')+'</td></tr>').join('')||'<tr><td colspan="5">ไม่พบสินค้าตามตัวกรอง</td></tr>';
   message('พบ '+qty(total)+' รายการ · แสดง '+qty(items.length)+' รายการในหน้านี้','success');paging();
  }catch(error){if(request!==requestId)return;total=0;E.stockScopeSummary.textContent='';E.body.innerHTML='<tr><td colspan="5">โหลดสต็อกไม่สำเร็จ</td></tr>';message(error.message||'โหลดสต็อกไม่สำเร็จ','error');paging();}
 }
 async function init(){
  try{
   const access=await window.TKNAuthGuard.requireAccess(null,{loadingText:'กำลังโหลดสต็อกรวม...'});if(!access)return;
   if(!['owner','admin'].includes(access.role)&&!(access.permissions||[]).some(p=>['inventory.view','dashboard.view','product.manage'].includes(p)))throw Error('ไม่มีสิทธิ์ดูสต็อก');
   const {data,error}=await supabaseClient.from('branches').select('id,code,name,is_active').order('sort_order').order('code');if(error)throw error;
   const branches=access.has_all_branches===false?(data||[]).filter(row=>row.id===access.branch_id):(data||[]);
   E.branch.innerHTML=(access.has_all_branches===false?'':'<option value="">ทุกสาขา (รวมทุกที่)</option>')+branches.map(row=>'<option value="'+esc(row.id)+'">'+esc(row.name)+(row.is_active===false?' (ปิดใช้งาน)':'')+'</option>').join('');
   if(params.get('branch')){if(!branches.some(row=>row.id===params.get('branch')))throw Error('ไม่พบสาขาที่เลือก');E.branch.value=params.get('branch');}
   E.stockState.value=['out','low','ready'].includes(params.get('stock'))?params.get('stock'):'';E.branch.disabled=false;E.search.disabled=false;
   await load();window.TKNAuthGuard.ready();
  }catch(error){message(error.message,'error');window.TKNAuthGuard?.fail(error,()=>location.reload());}
 }
 E.branch.addEventListener('change',()=>{page=1;load();});E.stockState.addEventListener('change',()=>{page=1;load();});E.search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;load();},200);});
 E.stockPrevious.addEventListener('click',()=>{if(page>1){page--;load();}});E.stockNext.addEventListener('click',()=>{if(page*size<total){page++;load();}});init();
})();

(() => {
  'use strict';
  function create({kind,host,message,parameters,render}) {
    const pager=document.createElement('div');pager.className='tkn-record-pager';
    pager.innerHTML='<button type="button" data-prev>ก่อนหน้า</button><span role="status"></span><button type="button" data-next>ถัดไป</button>';
    message.before(pager);
    const state={page:1,size:50,total:0,epoch:0,timer:null};
    const prev=pager.querySelector('[data-prev]'),next=pager.querySelector('[data-next]'),label=pager.querySelector('span');
    function controls(busy){const pages=Math.max(1,Math.ceil(state.total/state.size));label.textContent='หน้า '+state.page+'/'+pages+' · '+state.total.toLocaleString('th-TH')+' รายการ';prev.disabled=busy||state.page<=1;next.disabled=busy||state.page>=pages;}
    async function load({reset=false}={}) {
      clearTimeout(state.timer);if(reset)state.page=1;const epoch=++state.epoch;controls(true);message.textContent='กำลังโหลดข้อมูล…';
      const args={p_kind:kind,p_search:'',p_branch_id:null,p_status:'',p_entity:'',p_action:'',p_date_from:null,p_date_to:null,...parameters(),p_page:state.page,p_page_size:state.size};
      try {
        if(args.p_date_from&&args.p_date_to&&args.p_date_from>args.p_date_to)throw Error('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด');
        const {data,error}=await supabaseClient.rpc('business_records_page_v1',args);if(epoch!==state.epoch)return;if(error)throw error;
        state.total=Number(data?.total||0);if(!state.total)state.page=1;
        if(state.total&&(state.page-1)*state.size>=state.total){state.page=Math.ceil(state.total/state.size);return load();}
        render(data?.items||[],state.total);
        message.textContent='พบ '+state.total.toLocaleString('th-TH')+' รายการ · แสดง '+(data?.items||[]).length.toLocaleString('th-TH')+' รายการในหน้านี้';message.className='msg';
      } catch(error) { if(epoch===state.epoch){state.total=0;state.page=1;render([],0);message.textContent=error.message||'โหลดข้อมูลไม่สำเร็จ';message.className='msg error';} }
      finally {if(epoch===state.epoch)controls(false);}
    }
    prev.onclick=()=>{state.page--;load();};next.onclick=()=>{state.page++;load();};
    function search(){clearTimeout(state.timer);state.epoch++;state.timer=setTimeout(()=>load({reset:true}),200);}
    return Object.freeze({load,search});
  }
  window.TKNRecordPages=Object.freeze({create});
})();

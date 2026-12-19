(() => {
  'use strict';
  const indicator=document.getElementById('realtimeIndicator'),text=document.getElementById('realtimeText');
  let channel=null,refreshTimer=null,reconnectTimer=null,pollingTimer=null,pending=false,running=false,source='realtime',disposed=false;
  function setState(state,message){if(indicator&&indicator.dataset.state!==state)indicator.dataset.state=state;if(text&&text.textContent!==message)text.textContent=message;}
  function schedule(){if(!disposed&&!running&&refreshTimer===null)refreshTimer=setTimeout(flush,120);}
  function requestRefresh(reason='realtime'){pending=true;source=reason;schedule();}
  async function flush(){
    refreshTimer=null;if(disposed||running||!pending||document.hidden||!navigator.onLine)return;
    const reload=window.TKNDashboardRange?.reload;if(!reload)return;
    pending=false;running=true;const reason=source;
    try{const applied=await reload({quiet:true,source:reason});if(!disposed&&applied===true)setState('connected',reason==='polling'?'ตรวจสอบข้อมูลอัตโนมัติแล้ว':'อัปเดตล่าสุดจาก Realtime');}
    catch{if(!disposed)setState('offline','อัปเดตยังไม่สำเร็จ — จะแสดงข้อมูลล่าสุดไว้ก่อน');}
    finally{running=false;if(pending)schedule();}
  }
  function startPolling(){clearInterval(pollingTimer);pollingTimer=setInterval(()=>{if(!document.hidden&&navigator.onLine)requestRefresh('polling');},30000);}
  function removeChannel(){try{if(channel)window.supabaseClient?.removeChannel(channel);}catch{}channel=null;}
  function subscribe(){
    if(disposed)return;removeChannel();clearTimeout(reconnectTimer);startPolling();
    if(!window.supabaseClient?.channel){setState('offline','Realtime ยังไม่พร้อม — ระบบตรวจข้อมูลทุก 30 วินาที');return;}
    setState('connecting','กำลังเชื่อมต่อ Realtime');
    try{
      const builder=window.supabaseClient.channel('tkn-dashboard-'+Date.now());
      for(const table of ['sales','sales_returns','branch_inventory','products','categories','transfer_documents','marketplace_receiving_sessions','marketplace_receiving_items','stock_boxes','stock_box_items','label_print_queue'])builder.on('postgres_changes',{event:'*',schema:'public',table},()=>requestRefresh('realtime'));
      channel=builder.subscribe(status=>{
        if(disposed)return;
        if(status==='SUBSCRIBED'){setState('connected','Realtime พร้อมใช้งาน');const range=window.TKNDashboardRange;if(typeof range?.getData==='function'&&!range.getData()&&range.isLoading?.()===false)return;requestRefresh('connected');}
        else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){setState('offline','Realtime ขัดข้อง — ระบบตรวจข้อมูลทุก 30 วินาที');clearTimeout(reconnectTimer);reconnectTimer=setTimeout(subscribe,10000);}
      });
    }catch{setState('offline','Realtime ขัดข้อง — ระบบตรวจข้อมูลทุก 30 วินาที');}
  }
  function cleanup(){disposed=true;clearTimeout(refreshTimer);clearTimeout(reconnectTimer);clearInterval(pollingTimer);removeChannel();}
  window.addEventListener('online',subscribe);window.addEventListener('offline',()=>setState('offline','ออฟไลน์ — รอเชื่อมต่ออินเทอร์เน็ต'));
  window.addEventListener('beforeunload',cleanup);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&navigator.onLine)requestRefresh('polling');});
  window.TKNDashboardRealtime=Object.freeze({requestRefresh});subscribe();
})();

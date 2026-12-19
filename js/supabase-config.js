(() => {
  'use strict';
  const settings = window.TKN_SUPABASE_CONFIG || {};
  const url = String(settings.url || '').trim().replace(/\/$/, '');
  const key = String(settings.publishableKey || '').trim();
  const errors = [];
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(parsed.hostname))) errors.push('Supabase URL ต้องเป็น HTTPS');
  } catch { errors.push('ยังไม่ได้ตั้งค่า Supabase URL'); }
  let publicKey = key.startsWith('sb_publishable_') && key.length > 20;
  if (key.split('.').length === 3) {
    try { publicKey = JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon'; } catch { publicKey = false; }
  }
  if (!publicKey) errors.push('ต้องใช้ Publishable Key หรือ anon key ของโปรเจกต์');
  window.SUPABASE_URL = url;
  window.SUPABASE_PUBLISHABLE_KEY = key;
  window.SUPABASE_ANON_KEY = key;
  window.TKN_APP_CONFIG = Object.freeze({ready: errors.length === 0, errors});
  window.validateSupabaseConfig = () => ({valid: errors.length === 0, errors: [...errors]});
  // Share only unfinished access reads for the same client and exact session.
  // Completed results are never cached here; explicit refresh always reads again.
  if (!window.TKNAccessRequests) {
    const clients = new WeakMap();
    window.TKNAccessRequests = Object.freeze({read(client,session,{force=false}={}) {
      const execute=()=>{const query=client.rpc('current_access_context');return Promise.resolve(typeof query.abortSignal==='function'?query.abortSignal(AbortSignal.timeout(15000)):query);};
      if(force||!session?.access_token)return execute();
      let pending=clients.get(client);if(!pending){pending=new Map();clients.set(client,pending);}
      const token=session.access_token;if(pending.has(token))return pending.get(token);
      const request=execute().finally(()=>{if(pending.get(token)===request)pending.delete(token);});pending.set(token,request);return request;
    }});
  }
  if (!window.TKNLoadSupabaseSDK) {
    let loading=null;
    window.TKNLoadSupabaseSDK=()=>{
      if(window.supabase?.createClient)return Promise.resolve(window.supabase.createClient);
      if(loading)return loading;
      const source=new URL('./js/vendor/supabase-2.120.0.js',document.baseURI).href;
      loading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=source;script.async=true;
        const timer=setTimeout(()=>{script.remove();reject(new Error('โหลดส่วนเชื่อมต่อข้อมูลไม่สำเร็จ กรุณาลองใหม่'));},15000);
        script.onload=()=>{clearTimeout(timer);if(window.supabase?.createClient)resolve(window.supabase.createClient);else reject(new Error('ส่วนเชื่อมต่อข้อมูลไม่พร้อมใช้งาน'));};script.onerror=()=>{clearTimeout(timer);reject(new Error('โหลดส่วนเชื่อมต่อข้อมูลไม่สำเร็จ'));};document.head.append(script);
      }).catch(error=>{loading=null;throw error;});return loading;
    };
  }
  window.TKNInitializeSupabase = createClient => {
    if (errors.length) return null;
    if (!window.supabaseClient) {
      window.supabaseClient = createClient(url,key,{auth: {persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
      window.tknSupabaseClient = window.supabaseClient;
    }
    return window.supabaseClient;
  };
  if (window.supabase?.createClient) window.TKNInitializeSupabase(window.supabase.createClient);
})();

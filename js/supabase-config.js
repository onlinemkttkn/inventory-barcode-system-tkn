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

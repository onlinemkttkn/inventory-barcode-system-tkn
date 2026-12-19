if (!window.TKN_APP_CONFIG || !window.TKNInitializeSupabase) {
  if (!window.TKN_SUPABASE_CONFIG) await import('./supabase-settings.js');
  await import('./supabase-config.js');
}
// Reuse the local SDK/client already loaded by the page instead of a second CDN module graph.
export const supabaseClient = window.TKN_APP_CONFIG.ready ? (window.supabaseClient || window.TKNInitializeSupabase(await window.TKNLoadSupabaseSDK())) : null;
if (!supabaseClient) window.TKNAuthGuard?.fail(new Error(window.TKN_APP_CONFIG.errors.join(' ? ')));

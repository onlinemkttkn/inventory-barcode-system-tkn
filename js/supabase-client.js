import './supabase-settings.js';
import './supabase-config.js';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
export const supabaseClient = window.TKNInitializeSupabase(createClient);
if (!supabaseClient) window.TKNAuthGuard?.fail(new Error(window.TKN_APP_CONFIG.errors.join(' ? ')));

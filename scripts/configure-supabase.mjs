import fs from 'node:fs';
const args=Object.fromEntries(process.argv.slice(2).map((v,i,a)=>v.startsWith('--')?[v.slice(2),a[i+1]]:[]).filter(x=>x.length));
const url=String(args.url||process.env.SUPABASE_URL||'').replace(/\/$/,'');
const key=String(args.key||process.env.SUPABASE_PUBLISHABLE_KEY||'');
let validKey=key.startsWith('sb_publishable_') && key.length>20;
try { if(key.split('.').length===3)validKey=JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon'; }catch{}
if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url))throw new Error('Invalid Supabase URL');
if(!validKey || key.startsWith('sb_secret_'))throw new Error('Only publishable or anon keys belong in browser settings');
const response=await fetch(url+'/auth/v1/settings',{headers:{apikey:key},signal:AbortSignal.timeout(15000)});
if(!response.ok)throw new Error(`Supabase connection check failed: HTTP ${response.status}`);
fs.writeFileSync('js/supabase-settings.js',`// Public connection settings. Never store server credentials here.\nwindow.TKN_SUPABASE_CONFIG = Object.freeze(${JSON.stringify({url,publishableKey:key},null,2)});\n`);
console.log('Supabase public settings saved; Auth API connection passed.');

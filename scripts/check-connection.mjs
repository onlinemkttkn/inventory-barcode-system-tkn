import fs from 'node:fs';
import vm from 'node:vm';
const window={};vm.runInNewContext(fs.readFileSync('js/supabase-settings.js','utf8'),{window,Object});
const {url,publishableKey:key}=window.TKN_SUPABASE_CONFIG||{};
if(!url||!key){console.error('PENDING: configure the new Supabase project first.');process.exitCode=1;}
else {
 try{
  const settings=await fetch(url+'/auth/v1/settings',{headers:{apikey:key},signal:AbortSignal.timeout(15000)});
  if(!settings.ok)throw new Error('Auth settings HTTP '+settings.status);
  console.log('PASS Auth endpoint is reachable');
  if(process.env.SUPABASE_OWNER_PASSWORD){
   const login=await fetch(url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:'onlinetkn.mkt@gmail.com',password:process.env.SUPABASE_OWNER_PASSWORD}),signal:AbortSignal.timeout(15000)});
   const session=await login.json();if(!login.ok)throw new Error(session.msg||session.error_description||'Owner login failed');
   try{
    const context=await fetch(url+'/rest/v1/rpc/current_access_context',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(15000)});
    const data=await context.json();if(!context.ok||data.role!=='owner'||data.is_active!==true)throw new Error('Owner role or access context check failed');
    console.log('PASS real owner login and active owner permissions');
   }finally{await fetch(url+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token},signal:AbortSignal.timeout(15000)});}
  }else console.log('PENDING: real owner login has not been tested (SUPABASE_OWNER_PASSWORD is not set).');
 }catch(error){console.error(error.message);process.exitCode=1;}
}

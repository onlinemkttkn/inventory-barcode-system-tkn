const ITERATIONS=600000,encoder=new TextEncoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function digest(pin,salt){
 const material=await crypto.subtle.importKey('raw',encoder.encode(pin),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,256);
 return hex(new Uint8Array(bits));
}
export async function makeCashierVerifier(profile,pin){
 const salt=crypto.getRandomValues(new Uint8Array(32));
 return {user_id:profile.user_id,employee_code:profile.employee_code,credential_version:profile.credential_version,salt:hex(salt),iterations:ITERATIONS,verifier:await digest(pin,salt)};
}
export async function verifyCashierPin(cache,code,pin){
 if(cache?.iterations!==ITERATIONS||!/^[a-f0-9]{64}$/.test(cache.salt||'')||!/^[a-f0-9]{64}$/.test(cache.verifier||''))return false;
 if(cache.employee_code!==String(code).trim().toUpperCase())return false;
 const salt=new Uint8Array(cache.salt.match(/../g).map(x=>parseInt(x,16))),actual=await digest(pin,salt);
 let different=0;for(let i=0;i<actual.length;i++)different|=actual.charCodeAt(i)^cache.verifier.charCodeAt(i);return different===0;
}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTERNAL_DOMAIN='@staff.tkn.local';
class AccountError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const messages={OWNER_REQUIRED:'เฉพาะ Owner เท่านั้นที่จัดการบัญชีผู้ดูแลได้',CANNOT_DELETE_SELF:'ไม่สามารถลบบัญชีที่กำลังใช้งาน',CANNOT_DELETE_OWNER:'ไม่สามารถลบบัญชี Owner',CLOSE_CASHIER_SHIFT_FIRST:'กรุณาปิดกะของพนักงานก่อนลบบัญชี',ACCOUNT_DELETION_PENDING:'บัญชีนี้กำลังถูกลบ กรุณากดลบบัญชีอีกครั้ง',USER_NOT_FOUND:'ไม่พบบัญชีผู้ใช้',INVALID_CASHIER_PIN:'PIN ต้องเป็นตัวเลข 4–12 หลัก',LOGIN_CODE_MISMATCH:'รหัส Login ไม่ตรงกับรหัสพนักงาน'};
function fail(error){const text=String(error?.message||'จัดการบัญชีไม่สำเร็จ');if(/duplicate|already.*registered|already.*exist/i.test(text))throw new AccountError('รหัสพนักงานหรือบัญชีนี้มีอยู่แล้ว',409);throw new AccountError(messages[text]||text,/OWNER_REQUIRED|permission|ไม่มีสิทธิ์/i.test(text)?403:400);}
async function result(promise){const response=await promise;if(response.error)fail(response.error);return response.data;}
function password(value){if(typeof value!=='string'||[...value].length<6||new TextEncoder().encode(value).length>72)throw new AccountError('รหัสผ่านต้องมีอย่างน้อย 6 ตัว และไม่เกิน 72 ไบต์');return value;}
function employeeCode(value){const code=String(value||'').trim().toUpperCase();if(!/^[A-Z0-9._-]{2,32}$/.test(code))throw new AccountError('รหัสพนักงานใช้ A-Z, 0-9, จุด, ขีดกลาง หรือ _ ความยาว 2–32 ตัว');return code;}
function userId(value){if(!UUID.test(value||''))throw new AccountError('รหัสบัญชีไม่ถูกต้อง');return value;}
function employeeFields(body,creating){
 const code=employeeCode(body.employee_code),name=String(body.display_name||'').trim(),pin=body.pin||null;
 if(!name||name.length>120)throw new AccountError('กรุณาระบุชื่อพนักงานไม่เกิน 120 ตัว');
 if((creating&&!pin)||(pin&&!/^\d{4,12}$/.test(pin)))throw new AccountError('PIN ต้องเป็นตัวเลข 4–12 หลัก');
 if(body.branch_id&&!UUID.test(body.branch_id))throw new AccountError('สาขาไม่ถูกต้อง');
 const discount=Number(body.max_discount_percent??0);
 if(!Number.isFinite(discount)||discount<0||discount>100)throw new AccountError('ส่วนลดสูงสุดต้องอยู่ระหว่าง 0–100%');
 for(const key of ['can_open_drawer','is_active'])if(body[key]!==undefined&&typeof body[key]!=='boolean')throw new AccountError('สถานะบัญชีไม่ถูกต้อง');
 return {code,name,pin,role:String(body.role_code||'cashier'),branch:body.branch_id||null,discount,drawer:body.can_open_drawer===true,active:body.is_active!==false};
}
export function createEmployeeHandler({createClient,env}){
 return async request=>{
  const origin=request.headers.get('origin')||'',allowed=new Set(['https://onlinemkttkn.github.io',...(env('TKN_ALLOWED_ORIGINS')||'').split(',').filter(Boolean)]);
  const originAllowed=!origin||allowed.has(origin)||/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin);
  const cors={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(originAllowed&&origin?{'Access-Control-Allow-Origin':origin}:{}),'Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'};
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
  if(!originAllowed)return json({error:'เว็บไซต์นี้ไม่ได้รับอนุญาต'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method!=='POST')return json({error:'รองรับ POST เท่านั้น'},405);
  try{
   const authorization=request.headers.get('authorization')||'';
   if(!/^Bearer\s+\S+$/i.test(authorization))throw new AccountError('กรุณาเข้าสู่ระบบใหม่',401);
   const url=env('SUPABASE_URL'),key=env('SUPABASE_ANON_KEY'),serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
   if(!url||!key||!serviceKey)throw new AccountError('บริการบัญชียังไม่ได้ตั้งค่า',503);
   const actor=createClient(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
   const authenticated=await actor.auth.getUser(authorization.replace(/^Bearer\s+/i,''));
   if(authenticated.error||!authenticated.data?.user)throw new AccountError('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',401);
   const access=await result(actor.rpc('current_access_context'));
   if(!access?.is_active||access.user_id!==authenticated.data.user.id||!(access.permissions||[]).includes('user.manage'))throw new AccountError('ไม่มีสิทธิ์จัดการบัญชีผู้ใช้',403);
   const text=await request.text();if(text.length>16384)throw new AccountError('ข้อมูลคำขอใหญ่เกินไป',413);
   let body;try{body=JSON.parse(text);}catch{throw new AccountError('ข้อมูลคำขอไม่ถูกต้อง');}
   if(!body||typeof body!=='object'||Array.isArray(body))throw new AccountError('ข้อมูลคำขอไม่ถูกต้อง');
   if(!['create','update','reset_password','delete','sync_login'].includes(body.action))throw new AccountError('ไม่รองรับคำสั่งนี้');
   const service=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
   const save=(id,fields,email)=>result(actor.rpc('admin_save_employee_v1',{p_user_id:id,p_employee_code:fields.code,p_display_name:fields.name,p_role_code:fields.role,p_branch_id:fields.branch,p_pin:fields.pin,p_max_discount_percent:fields.discount,p_can_open_drawer:fields.drawer,p_is_active:fields.active,p_email:email}));
   if(body.action==='create'){
    const fields=employeeFields(body,true),secret=password(body.password),email=fields.code.toLowerCase()+INTERNAL_DOMAIN;
    const catalog=await result(actor.rpc('admin_access_control_catalog'));
    if(!(catalog?.roles||[]).some(role=>role.code===fields.role&&role.is_active!==false))throw new AccountError('Role ไม่ถูกต้อง');
    if(access.role!=='owner'&&['owner','admin'].includes(fields.role))throw new AccountError(messages.OWNER_REQUIRED,403);
    const created=await result(service.auth.admin.createUser({email,password:secret,email_confirm:true,user_metadata:{full_name:fields.name}}));
    if(!created?.user?.id)throw new AccountError('สร้างบัญชี Login ไม่สำเร็จ',502);
    try{await save(created.user.id,fields,email);}catch(error){
     const removed=await service.auth.admin.deleteUser(created.user.id,false);
     if(removed.error)throw new AccountError('สร้างข้อมูลพนักงานไม่สำเร็จ บัญชี Login ยังไม่เปิดใช้งาน กรุณาตรวจรายการผู้ใช้',502);
     throw error;
    }
    return json({success:true,user_id:created.user.id,employee_code:fields.code});
   }
   const id=userId(body.user_id),target=await result(actor.rpc('admin_employee_target_v1',{p_user_id:id,p_action:body.action}));
   if(body.action==='delete'){
    if(target.archived)return json({success:true,user_id:id,already_deleted:true});
    await result(actor.rpc('admin_prepare_employee_delete_v1',{p_user_id:id}));
    const removed=await service.auth.admin.deleteUser(id,true);
    if(removed.error&&!/not found|already.*deleted/i.test(removed.error.message||''))throw new AccountError('ปิดบัญชีแล้ว แต่ลบ Login ยังไม่สำเร็จ กรุณากดลบบัญชีอีกครั้ง',502);
    await result(actor.rpc('admin_finish_employee_action_v1',{p_user_id:id,p_action:'deleted'}));
    return json({success:true,user_id:id});
   }
   if(body.action==='reset_password'){
    await result(service.auth.admin.updateUserById(id,{password:password(body.password)}));
    await result(actor.rpc('admin_finish_employee_action_v1',{p_user_id:id,p_action:'password_changed'}));
    return json({success:true,user_id:id});
   }
   const existing=await result(service.auth.admin.getUserById(id)),oldEmail=existing?.user?.email;
   if(!oldEmail)throw new AccountError('ไม่พบบัญชี Login');
   const fields=body.action==='update'?employeeFields(body,false):null;
   const code=fields?.code||employeeCode(body.employee_code),internal=oldEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
   if(body.action==='sync_login'&&(!internal||code!==target.employee_code))throw new AccountError('บัญชีนี้ไม่รองรับการเปลี่ยนรหัส Login');
   const email=internal?code.toLowerCase()+INTERNAL_DOMAIN:oldEmail,changed=email!==oldEmail.toLowerCase();
   if(changed)await result(service.auth.admin.updateUserById(id,{email,email_confirm:true}));
   try{
    if(fields)await save(id,fields,email);
    else await result(actor.rpc('admin_finish_employee_action_v1',{p_user_id:id,p_action:'login_synced',p_email:email}));
   }catch(error){
    if(changed){const reverted=await service.auth.admin.updateUserById(id,{email:oldEmail,email_confirm:true});if(reverted.error)throw new AccountError('ข้อมูลพนักงานไม่ถูกบันทึก และคืนค่า Login ไม่สำเร็จ กรุณาตรวจบัญชีนี้',502);}
    throw error;
   }
   return json({success:true,user_id:id,employee_code:code});
  }catch(error){return json({error:error instanceof AccountError?error.message:'บริการจัดการบัญชีขัดข้อง กรุณาลองใหม่'},error instanceof AccountError?error.status:500);}
 };
}

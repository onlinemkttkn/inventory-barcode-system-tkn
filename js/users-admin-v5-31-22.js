import { supabaseClient } from './supabase-client.js';
import { loadAccessContext, guardPage } from './access-control.js';

const E = {
  search: document.getElementById('search'),
  reload: document.getElementById('reload'),
  rows: document.getElementById('rows'),
  message: document.getElementById('message'),
  roleFilter: document.getElementById('roleFilter'),
  statusFilter: document.getElementById('statusFilter'),
  permissionRole: document.getElementById('permissionRole'),
  permissionGrid: document.getElementById('permissionGrid'),
  permissionMessage: document.getElementById('permissionMessage'),
  savePermissions: document.getElementById('savePermissions'),
  permissionCard: document.getElementById('permissionCard'),
  userCard: document.getElementById('userCard'),
  rpcStatus: document.getElementById('rpcStatus'),
  actorStatus: document.getElementById('actorStatus'),
  createEmployeeBtn: document.getElementById('createEmployeeBtn'),
  createEmployeeDialog: document.getElementById('createEmployeeDialog'),
  createEmployeeForm: document.getElementById('createEmployeeForm'),
  closeEmployeeDialog: document.getElementById('closeEmployeeDialog'),
  cancelEmployeeBtn: document.getElementById('cancelEmployeeBtn'),
  submitEmployeeBtn: document.getElementById('submitEmployeeBtn'),
  createEmployeeMessage: document.getElementById('createEmployeeMessage'),
  newEmployeeCode: document.getElementById('newEmployeeCode'),
  newDisplayName: document.getElementById('newDisplayName'),
  newRole: document.getElementById('newRole'),
  newBranch: document.getElementById('newBranch'),
  newLoginPassword: document.getElementById('newLoginPassword'),
  confirmLoginPassword: document.getElementById('confirmLoginPassword'),
  newPin: document.getElementById('newPin'),
  newMaxDiscount: document.getElementById('newMaxDiscount'),
  newCanOpenDrawer: document.getElementById('newCanOpenDrawer'),
  newIsActive: document.getElementById('newIsActive'),
  newLoginPreview: document.getElementById('newLoginPreview')
};
Object.assign(E,Object.fromEntries(['employeePasswordDialog','employeePasswordForm','passwordAccountLabel','employeeNewPassword','employeeConfirmPassword','employeePasswordMessage','cancelEmployeePassword','saveEmployeePassword','deleteEmployeeDialog','deleteEmployeeForm','deleteAccountLabel','deleteAccountCode','deleteAccountConfirm','deleteEmployeeMessage','cancelDeleteEmployee','confirmDeleteEmployee'].map(id=>[id,document.getElementById(id)])));

let accessContext = null;
let roles = [];
let branches = [];
let users = [];
let permissions = [];
let rolePermissions = new Map();
let busyUsers = new Set();
let pageBusy = false;
let creatingEmployee=false,passwordTarget=null,deleteTarget=null,passwordBusy=false,deleteBusy=false;
let editTarget=null,editBusy=false;
Object.assign(E,Object.fromEntries(['editEmployeeDialog','editEmployeeForm','editEmployeeTitle','editEmployeeAccount','editEmployeeFields','editEmployeeNotice','editEmployeeMessage','closeEditEmployee','cancelEditEmployee','saveEditEmployee'].map(id=>[id,document.getElementById(id)])));
const canEditUser=user=>Boolean(user&&!user.deletion_pending&&(canManageOwner()||!['owner','admin'].includes(user.role_code)));
const canDeleteUser=user=>Boolean(user&&user.user_id!==accessContext?.user_id&&user.role_code!=='owner'&&(canManageOwner()||user.role_code!=='admin'));
const validPassword=value=>[...value].length>=6&&new TextEncoder().encode(value).length<=72;

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#039;'
})[char]);

const roleLabel = role => `${role.name_th || role.code} (${role.code})`;
const canManageOwner = () => accessContext?.role === 'owner';
const INTERNAL_LOGIN_DOMAIN = 'staff.tkn.local';
const isInternalLogin = email => String(email || '').toLowerCase().endsWith(`@${INTERNAL_LOGIN_DOMAIN}`);
const normalizeEmployeeCode = code => String(code || '').trim().toUpperCase();
const internalEmailFor = code => `${normalizeEmployeeCode(code).toLowerCase()}@${INTERNAL_LOGIN_DOMAIN}`;

function setCreateMessage(text, type = '') {
  if (!E.createEmployeeMessage) return;
  E.createEmployeeMessage.textContent = text || '';
  E.createEmployeeMessage.className = type ? `employee-dialog-message ${type}` : 'employee-dialog-message';
}

async function invokeEmployeeFunction(body) {
  const { data, error } = await supabaseClient.functions.invoke('admin-employee-account', { body });
  if (error) {
    let detail = error.message || 'เรียก Employee Account Function ไม่สำเร็จ';
    try {
      const response = error.context;
      if (response?.json) {
        const payload = await response.json();
        if (payload?.error) detail = payload.error;
      }
    } catch (_) {}
    throw new Error(detail);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

function setMessage(element, text, type = '') {
  if (!element) return;
  element.textContent = text || '';
  const kind=element.closest('.employee-dialog')?'employee-dialog-message':'message';
  element.className = type ? `${kind} ${type}` : kind;
}

function setPageBusy(value) {
  pageBusy = Boolean(value);
  E.permissionCard?.classList.toggle('is-busy', pageBusy);
  E.userCard?.classList.toggle('is-busy', pageBusy);
  E.reload.disabled = pageBusy;
  E.savePermissions.disabled = pageBusy || E.permissionRole.value==='event_cashier';
  E.createEmployeeBtn.disabled = pageBusy;
}

function normalizeCatalog(data) {
  const value = data && typeof data === 'object' ? data : {};
  return {
    roles: Array.isArray(value.roles) ? value.roles : [],
    permissions: Array.isArray(value.permissions) ? value.permissions : [],
    rolePermissions: Array.isArray(value.role_permissions)
      ? value.role_permissions
      : [],
    branches: Array.isArray(value.branches) ? value.branches : []
  };
}

async function loadCatalog() {
  const { data, error } = await supabaseClient.rpc(
    'admin_access_control_catalog'
  );
  if (error) throw error;

  const catalog = normalizeCatalog(data);
  roles = catalog.roles;
  permissions = catalog.permissions;
  branches = catalog.branches;

  rolePermissions = new Map();
  for (const row of catalog.rolePermissions) {
    if (!rolePermissions.has(row.role_id)) {
      rolePermissions.set(row.role_id, new Set());
    }
    rolePermissions.get(row.role_id).add(row.permission_id);
  }

  const allRoleOptions = roles.map(role =>
    `<option value="${esc(role.code)}">${esc(roleLabel(role))}</option>`
  ).join('');

  const manageableRoles = roles.filter(
    role => canManageOwner() || !['owner', 'admin'].includes(role.code)
  );

  E.roleFilter.innerHTML =
    '<option value="ALL">ทุก Role</option>' + allRoleOptions;

  E.permissionRole.innerHTML = manageableRoles.map(role =>
    `<option value="${esc(role.code)}">${esc(roleLabel(role))}</option>`
  ).join('');

  renderPermissionGrid();
  renderCreateOptions();
}

function normalizeUsersPayload(data) {
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data?.users)
      ? data.users
      : Array.isArray(data?.data)
        ? data.data
        : [];

  return rows
    .filter(row => row && typeof row === 'object' && row.user_id)
    .map(row => ({
      user_id: String(row.user_id),
      email: row.email == null ? '' : String(row.email),
      full_name: row.full_name == null ? '' : String(row.full_name),
      role_code: row.role_code == null ? 'staff' : String(row.role_code),
      role_name_th: row.role_name_th == null ? '' : String(row.role_name_th),
      is_active: row.is_active !== false,
      last_sign_in_at: row.last_sign_in_at || null,
      employee_code: row.employee_code == null ? '' : String(row.employee_code),
      cashier_display_name: row.cashier_display_name == null
        ? ''
        : String(row.cashier_display_name),
      cashier_branch_id: row.cashier_branch_id || null,
      max_discount_percent: Number(row.max_discount_percent || 0),
      can_open_drawer: row.can_open_drawer === true,
      cashier_is_active: row.cashier_is_active === true,
      deletion_pending:row.deletion_pending===true
    }));
}

async function loadUsers() {
  setMessage(E.message, 'กำลังโหลด...');

  const { data, error } = await supabaseClient.rpc('admin_list_users');
  if (error) throw error;

  users = normalizeUsersPayload(data);
  renderUsers();

  setMessage(
    E.message,
    users.length
      ? `พบ ${users.length} บัญชี`
      : 'RPC ทำงาน แต่ไม่พบข้อมูลผู้ใช้',
    users.length ? 'success' : ''
  );
}

async function init() {
  if (pageBusy) return;
  setPageBusy(true);

  try {
    accessContext = await loadAccessContext(supabaseClient);
    if (!guardPage(accessContext, 'user.manage')) return;

    E.rpcStatus.textContent = 'RPC 3.5.5 พร้อมใช้งาน';
    E.actorStatus.textContent =
      `${accessContext.role_name_th || accessContext.role} · ` +
      `${accessContext.full_name || accessContext.email || '-'}`;

    await loadCatalog();
    await loadUsers();
    const url=new URL(location.href);
    if(url.searchParams.get('create')==='1'){
      url.searchParams.delete('create');history.replaceState(null,'',url.pathname+url.search+url.hash);openCreateEmployee();
    }
  } catch (error) {
    console.error('Users admin init error:', error);
    E.rpcStatus.textContent = 'RPC ยังไม่พร้อม';
    setMessage(
      E.message,
      error.message || 'เปิดหน้าจัดการสิทธิ์ไม่สำเร็จ',
      'error'
    );
  } finally {
    setPageBusy(false);
  }
}

function renderUsers() {
  if (!E.rows) return;
  const q=E.search.value.trim().toLowerCase();
  const filtered=users.filter(user=>
    (E.roleFilter.value==='ALL'||user.role_code===E.roleFilter.value)&&
    (E.statusFilter.value==='ALL'||(E.statusFilter.value==='ACTIVE'?user.is_active:!user.is_active))&&
    (!q||[user.email,user.full_name,user.cashier_display_name,user.role_code,user.role_name_th,user.employee_code].some(value=>String(value||'').toLowerCase().includes(q)))
  );
  E.rows.innerHTML=filtered.map(user=>{
    const role=roles.find(role=>role.code===user.role_code),branch=branches.find(branch=>branch.id===user.cashier_branch_id);
    const name=user.cashier_display_name||user.full_name||user.employee_code||user.email||'-';
    const login=user.employee_code||user.email||'-';
    const date=user.last_sign_in_at&&!Number.isNaN(Date.parse(user.last_sign_in_at))?new Date(user.last_sign_in_at):null;
    return '<tr data-id="'+esc(user.user_id)+'" '+(busyUsers.has(user.user_id)?'inert':'')+'>'+
      '<td><button class="user-edit-trigger" type="button" aria-haspopup="dialog" aria-controls="editEmployeeDialog"><strong>'+esc(name)+'</strong><small>'+esc(login)+'</small></button></td>'+
      '<td data-label="Role">'+esc(role?.name_th||user.role_name_th||user.role_code)+'</td>'+
      '<td data-label="สาขา">'+esc(branch?branch.code+' — '+branch.name:user.cashier_branch_id?'สาขาไม่อยู่ในรายการ':'ทุกสาขา (รวมทุกที่)')+'</td>'+
      '<td data-label="สถานะ"><span class="user-account-status '+(user.deletion_pending?'pending':user.is_active?'active':'inactive')+'">'+(user.deletion_pending?'รอลบบัญชี':user.is_active?'ใช้งาน':'ปิดใช้งาน')+'</span></td>'+
      '<td data-label="เข้าใช้ล่าสุด">'+(date?esc(date.toLocaleDateString('th-TH'))+'<small>'+esc(date.toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}))+'</small>':'ยังไม่มีข้อมูล')+'</td></tr>';
  }).join('')||'<tr><td colspan="5">ไม่พบข้อมูล</td></tr>';
}

function updateEditorAvailability() {
  const current=users.find(user=>user.user_id===editTarget?.user_id)||editTarget;
  const locked=editBusy||passwordBusy||deleteBusy;
  E.editEmployeeFields.disabled=locked||!canEditUser(current);
  E.saveEditEmployee.disabled=locked||!canEditUser(current);
  E.closeEditEmployee.disabled=locked;
  E.cancelEditEmployee.disabled=locked;
  E.editEmployeeForm.querySelector('.reset-login-password').disabled=locked||!canEditUser(current);
  const deleteButton=E.editEmployeeForm.querySelector('.delete-user');
  deleteButton.disabled=locked||!canDeleteUser(current);
  deleteButton.textContent=current?.deletion_pending?'ลองลบบัญชีอีกครั้ง':'ลบบัญชี';
  E.editEmployeeNotice.textContent=current?.deletion_pending?'บัญชีนี้ปิดใช้งานและรอลบ สามารถกดลองลบบัญชีอีกครั้งได้':!canEditUser(current)?'บัญชีนี้ต้องให้ Owner เป็นผู้แก้ไข':'';
}

function openUserEditor(userId) {
  const user=users.find(user=>user.user_id===userId);
  if(!user||pageBusy||busyUsers.has(userId)||!accessContext?.permissions?.includes('user.manage'))return;
  editTarget=user;
  const form=E.editEmployeeForm;
  form.reset();form.dataset.id=userId;
  E.editEmployeeTitle.textContent=user.cashier_display_name||user.full_name||user.employee_code||'แก้ไขผู้ใช้งาน';
  E.editEmployeeAccount.textContent=user.employee_code||user.email||'';
  const availableRoles=roles.filter(role=>canManageOwner()||!['owner','admin'].includes(role.code)||role.code===user.role_code);
  form.querySelector('.role').innerHTML=availableRoles.map(role=>'<option value="'+esc(role.code)+'">'+esc(roleLabel(role))+'</option>').join('');
  form.querySelector('.role').value=user.role_code;
  form.querySelector('.branch').innerHTML='<option value="">ทุกสาขา (รวมทุกที่)</option>'+branches.map(branch=>'<option value="'+esc(branch.id)+'">'+esc(branch.code+' — '+branch.name)+'</option>').join('');
  if(user.cashier_branch_id&&!branches.some(branch=>branch.id===user.cashier_branch_id)){
    const option=new Option('สาขาเดิม (ไม่อยู่ในรายการ)',user.cashier_branch_id);form.querySelector('.branch').add(option);
  }
  form.querySelector('.branch').value=user.cashier_branch_id||'';
  form.querySelector('.employee-code').value=user.employee_code;
  form.querySelector('.display-name').value=user.cashier_display_name||user.full_name||'';
  form.querySelector('.max-discount').value=user.max_discount_percent;
  form.querySelector('.active').checked=user.is_active;
  form.querySelector('.drawer').checked=user.can_open_drawer;
  setMessage(E.editEmployeeMessage,'');updateEditorAvailability();
  E.editEmployeeDialog.showModal();
}

function closeUserEditor() {
  if(editBusy||passwordBusy||deleteBusy)return;
  const userId=editTarget?.user_id;
  E.editEmployeeForm.reset();delete E.editEmployeeForm.dataset.id;editTarget=null;
  E.editEmployeeDialog.close();
  const row=[...E.rows.querySelectorAll('tr[data-id]')].find(row=>row.dataset.id===userId);
  if(row&&!busyUsers.has(userId))row.inert=false;
  (row?.querySelector('.user-edit-trigger')||E.search).focus({preventScroll:true});
}

function refreshPermissionCount(moduleElement) {
  const inputs = [
    ...moduleElement.querySelectorAll('input[type="checkbox"]')
  ];
  const checked = inputs.filter(input => input.checked).length;
  const count = moduleElement.querySelector('.permission-count');
  if (count) count.textContent = `${checked}/${inputs.length} สิทธิ์`;
}

function renderPermissionGrid() {
  const role = roles.find(
    item => item.code === E.permissionRole.value
  ) || roles.find(
    item => canManageOwner() || !['owner', 'admin'].includes(item.code)
  );

  if (!role) {
    E.permissionGrid.textContent = 'ไม่พบ Role ที่จัดการได้';
    return;
  }

  E.permissionRole.value = role.code;
  E.savePermissions.disabled=pageBusy||role.code==='event_cashier';
  if(role.code==='event_cashier'){E.permissionGrid.textContent='บทบาทนี้กำหนดให้ขายเฉพาะ Event ที่ได้รับมอบหมาย และต้องเลือกงานก่อนขาย หากต้องการใช้เมนูอื่นให้เปลี่ยน Role ของบัญชี';return;}
  const selected = rolePermissions.get(role.id) || new Set();
  const modules = new Map();

  for (const permission of permissions) {
    const moduleName = permission.module || 'other';
    if (!modules.has(moduleName)) modules.set(moduleName, []);
    modules.get(moduleName).push(permission);
  }

  E.permissionGrid.innerHTML = [...modules.entries()]
    .map(([moduleName, items], index) => `
      <details class="permission-module" ${index === 0 ? 'open' : ''}>
        <summary>
          <span>${esc(moduleName)}</span>
          <span class="permission-count">${
            items.filter(permission => selected.has(permission.id)).length
          }/${items.length} สิทธิ์</span>
        </summary>
        <div class="permission-items">
          ${items.map(permission => `
            <label class="permission-item">
              <input type="checkbox"
                value="${esc(permission.code)}"
                ${selected.has(permission.id) ? 'checked' : ''}>
              <span>
                <strong>${esc(permission.name_th || permission.code)}</strong>
                <small>${esc(permission.code)}</small>
              </span>
            </label>
          `).join('')}
        </div>
      </details>
    `).join('');

  E.permissionGrid.querySelectorAll('.permission-module').forEach(module => {
    module.addEventListener('change', () => refreshPermissionCount(module));
  });
}

async function saveUser(event) {
 event.preventDefault();
 const form=E.editEmployeeForm,userId=editTarget?.user_id;
 const current=users.find(user=>user.user_id===userId);
 if(!userId||editBusy||busyUsers.has(userId)||!canEditUser(current))return;
 const pin=form.querySelector('.pin').value.trim(),code=normalizeEmployeeCode(form.querySelector('.employee-code').value);
 if(pin&&!/^\d{4,12}$/.test(pin))return setMessage(E.editEmployeeMessage,'PIN ต้องเป็นตัวเลข 4–12 หลัก','error');
 if(!/^[A-Z0-9._-]{2,32}$/.test(code))return setMessage(E.editEmployeeMessage,'กรุณาระบุรหัสพนักงานให้ถูกต้อง','error');
 const displayName=form.querySelector('.display-name').value.trim(),discount=Number(form.querySelector('.max-discount').value);
 if(!displayName||!Number.isFinite(discount)||discount<0||discount>100)return setMessage(E.editEmployeeMessage,'กรุณาตรวจชื่อและส่วนลดสูงสุด 0–100%','error');
 const body={action:'update',user_id:userId,employee_code:code,display_name:displayName,
   role_code:form.querySelector('.role').value,branch_id:form.querySelector('.branch').value||null,pin,
   max_discount_percent:discount,can_open_drawer:form.querySelector('.drawer').checked,is_active:form.querySelector('.active').checked};
 editBusy=true;busyUsers.add(userId);updateEditorAvailability();setMessage(E.editEmployeeMessage,'กำลังบันทึก...');
 try{
  await invokeEmployeeFunction(body);
  form.querySelector('.pin').value='';
  let refreshed=true;try{await loadUsers();}catch{refreshed=false;}
  editBusy=false;busyUsers.delete(userId);closeUserEditor();
  setMessage(E.message,refreshed?'บันทึกข้อมูลพนักงานและ Login เรียบร้อย':'บันทึกข้อมูลแล้ว แต่ยังโหลดรายการใหม่ไม่ได้ กรุณากดรีเฟรชข้อมูล',refreshed?'success':'error');
 }catch(error){setMessage(E.editEmployeeMessage,error.message||'บันทึกไม่สำเร็จ','error');}
 finally{editBusy=false;busyUsers.delete(userId);updateEditorAvailability();E.rows.querySelectorAll('tr[data-id]').forEach(node=>node.inert=busyUsers.has(node.dataset.id));}
}

function renderCreateOptions() {
  if (!E.newRole || !E.newBranch) return;
  const availableRoles = roles.filter(role => canManageOwner() || !['owner','admin'].includes(role.code));
  E.newRole.innerHTML = availableRoles.map(role =>
    `<option value="${esc(role.code)}">${esc(roleLabel(role))}</option>`
  ).join('');
  if (availableRoles.some(role => role.code === 'cashier')) E.newRole.value = 'cashier';
  E.newBranch.innerHTML = '<option value="">ทุกสาขา (รวมทุกที่)</option>' + branches.map(branch =>
    `<option value="${esc(branch.id)}">${esc(branch.code)} — ${esc(branch.name)}</option>`
  ).join('');
}

function updateNewLoginPreview() {
  const code = normalizeEmployeeCode(E.newEmployeeCode?.value);
  E.newLoginPreview.textContent = code ? `${code}  →  Login ด้วยรหัสพนักงานนี้` : 'กรอกรหัสพนักงาน';
}

function openCreateEmployee() {
  if (!E.createEmployeeDialog || creatingEmployee || !accessContext?.permissions?.includes('user.manage')) return;
  E.createEmployeeForm?.reset();
  E.newMaxDiscount.value = '0';
  E.newIsActive.checked = true;
  renderCreateOptions();
  setCreateMessage('');
  updateNewLoginPreview();
  E.createEmployeeDialog.showModal();
  setTimeout(() => E.newEmployeeCode?.focus(), 0);
}

function closeCreateEmployee() {
  if(creatingEmployee)return;
  E.createEmployeeForm?.reset();
  if (E.createEmployeeDialog?.open) E.createEmployeeDialog.close();
}

async function createEmployee(event) {
  event.preventDefault();
  if(creatingEmployee)return;
  const employeeCode = normalizeEmployeeCode(E.newEmployeeCode.value);
  const displayName = E.newDisplayName.value.trim();
  const roleCode = E.newRole.value;
  const branchId = E.newBranch.value || null;
  const password = E.newLoginPassword.value;
  const confirmPassword = E.confirmLoginPassword.value;
  const pin = E.newPin.value.trim();
  const maxDiscount = Number(E.newMaxDiscount.value || 0);
  const isActive=E.newIsActive.checked;

  if (!/^[A-Z0-9._-]{2,32}$/.test(employeeCode)) {
    return setCreateMessage('รหัสพนักงานใช้ A-Z, 0-9, จุด, ขีดกลาง หรือ _ ความยาว 2–32 ตัว', 'error');
  }
  if (!displayName) return setCreateMessage('กรุณากรอกชื่อพนักงาน', 'error');
  if (!validPassword(password)) return setCreateMessage('รหัสผ่านต้องมีอย่างน้อย 6 ตัว และไม่เกิน 72 ไบต์', 'error');
  if (password !== confirmPassword) return setCreateMessage('ยืนยันรหัสผ่านไม่ตรงกัน', 'error');
  if (!/^\d{4,12}$/.test(pin)) return setCreateMessage('PIN ต้องเป็นตัวเลข 4–12 หลัก', 'error');
  if (maxDiscount < 0 || maxDiscount > 100) return setCreateMessage('ส่วนลดสูงสุดต้องอยู่ระหว่าง 0–100%', 'error');

  creatingEmployee=true;
  E.submitEmployeeBtn.disabled = true;
  setCreateMessage('กำลังสร้างบัญชีพนักงาน...');
  try {
    const result = await invokeEmployeeFunction({
      action: 'create',
      employee_code: employeeCode,
      display_name: displayName,
      role_code: roleCode,
      branch_id: branchId,
      password,
      pin,
      max_discount_percent: maxDiscount,
      can_open_drawer: E.newCanOpenDrawer.checked,
      is_active: isActive
    });
    E.newLoginPassword.value='';E.confirmLoginPassword.value='';E.newPin.value='';
    E.search.value=result?.employee_code||employeeCode;E.roleFilter.value='ALL';E.statusFilter.value='ALL';
    let refreshed=true;
    try{await loadUsers();}catch{refreshed=false;}
    creatingEmployee=false;closeCreateEmployee();
    setMessage(E.message,refreshed?`สร้างผู้ใช้ ${result?.employee_code||employeeCode} เรียบร้อย${isActive?' พร้อมเข้าสู่ระบบ':' (ปิดใช้งานไว้)'}`:'สร้างผู้ใช้เรียบร้อย แต่ยังโหลดรายการใหม่ไม่ได้ กรุณากดรีเฟรชข้อมูล',refreshed?'success':'error');
  } catch (error) {
    console.error('Create employee error:', error);
    setCreateMessage(error.message || 'สร้างบัญชีไม่สำเร็จ', 'error');
  } finally {
    creatingEmployee=false;
    E.submitEmployeeBtn.disabled = false;
  }
}

function openEmployeePassword(row){
 const user=users.find(user=>user.user_id===row?.dataset.id);if(!canEditUser(user)||busyUsers.has(user.user_id))return;
 passwordTarget=user;E.employeePasswordForm.reset();E.passwordAccountLabel.textContent=user.employee_code||user.email;
 setMessage(E.employeePasswordMessage,'');E.employeePasswordDialog.showModal();E.employeeNewPassword.focus();
}
function closeEmployeePassword(){if(passwordBusy)return;E.employeePasswordForm.reset();passwordTarget=null;E.employeePasswordDialog.close();}
async function saveEmployeePassword(event){
 event.preventDefault();if(passwordBusy||!passwordTarget||busyUsers.has(passwordTarget.user_id))return;
 const password=E.employeeNewPassword.value;
 if(!validPassword(password))return setMessage(E.employeePasswordMessage,'รหัสผ่านต้องมีอย่างน้อย 6 ตัว และไม่เกิน 72 ไบต์','error');
 if(password!==E.employeeConfirmPassword.value)return setMessage(E.employeePasswordMessage,'ยืนยันรหัสผ่านไม่ตรงกัน','error');
 const id=passwordTarget.user_id;passwordBusy=true;busyUsers.add(id);E.saveEmployeePassword.disabled=true;E.cancelEmployeePassword.disabled=true;
 setMessage(E.employeePasswordMessage,'กำลังบันทึกรหัสผ่าน...');
 try{await invokeEmployeeFunction({action:'reset_password',user_id:id,password});E.employeePasswordForm.reset();passwordBusy=false;closeEmployeePassword();setMessage(E.editEmployeeMessage,'เปลี่ยนรหัสผ่านเรียบร้อย','success');}
 catch(error){setMessage(E.employeePasswordMessage,error.message||'เปลี่ยนรหัสผ่านไม่สำเร็จ','error');}
 finally{passwordBusy=false;busyUsers.delete(id);E.saveEmployeePassword.disabled=false;E.cancelEmployeePassword.disabled=false;}
}
function openDeleteEmployee(row){
 const user=users.find(user=>user.user_id===row?.dataset.id);if(!canDeleteUser(user)||busyUsers.has(user.user_id))return;
 deleteTarget=user;E.deleteEmployeeForm.reset();E.deleteAccountLabel.textContent=user.cashier_display_name||user.full_name||user.email;
 E.deleteAccountCode.textContent=user.employee_code||user.email;setMessage(E.deleteEmployeeMessage,'');E.deleteEmployeeDialog.showModal();E.deleteAccountConfirm.focus();
}
function closeDeleteEmployee(){if(deleteBusy)return;E.deleteEmployeeForm.reset();deleteTarget=null;E.deleteEmployeeDialog.close();}
async function deleteEmployee(event){
 event.preventDefault();if(deleteBusy||!deleteTarget||busyUsers.has(deleteTarget.user_id))return;
 if(E.deleteAccountConfirm.value.trim()!==(deleteTarget.employee_code||deleteTarget.email))return setMessage(E.deleteEmployeeMessage,'กรุณาพิมพ์รหัสบัญชีให้ตรงกันก่อนลบ','error');
 const id=deleteTarget.user_id;deleteBusy=true;busyUsers.add(id);E.confirmDeleteEmployee.disabled=true;E.cancelDeleteEmployee.disabled=true;
 setMessage(E.deleteEmployeeMessage,'กำลังลบบัญชี...');
 try{await invokeEmployeeFunction({action:'delete',user_id:id});deleteBusy=false;closeDeleteEmployee();closeUserEditor();let refreshed=true;try{await loadUsers();}catch{refreshed=false;}setMessage(E.message,refreshed?'ลบบัญชีแล้ว ประวัติรายการเดิมยังอยู่':'ลบบัญชีแล้ว แต่ยังโหลดรายการใหม่ไม่ได้ กรุณากดรีเฟรชข้อมูล',refreshed?'success':'error');}
 catch(error){setMessage(E.deleteEmployeeMessage,error.message||'ลบบัญชีไม่สำเร็จ','error');await loadUsers().catch(()=>{});}
 finally{deleteBusy=false;busyUsers.delete(id);E.confirmDeleteEmployee.disabled=false;E.cancelDeleteEmployee.disabled=false;updateEditorAvailability();E.rows.querySelectorAll('tr[data-id]').forEach(node=>node.inert=busyUsers.has(node.dataset.id));}
}

async function saveRolePermissions() {
  const role = E.permissionRole.value;
  if(role==='event_cashier')return;
  if (!role || pageBusy) return;

  const codes = [
    ...E.permissionGrid.querySelectorAll(
      'input[type="checkbox"]:checked'
    )
  ].map(input => input.value);

  if (!confirm(`ยืนยันบันทึกสิทธิ์ของ Role "${role}" หรือไม่`)) {
    return;
  }

  E.savePermissions.disabled = true;
  setMessage(E.permissionMessage, 'กำลังบันทึก...');

  try {
    const { data, error } = await supabaseClient.rpc(
      'admin_set_role_permissions',
      {
        p_role_code: role,
        p_permission_codes: codes
      }
    );
    if (error) throw error;

    setMessage(
      E.permissionMessage,
      `บันทึกสิทธิ์ ${data?.permission_count ?? codes.length} รายการแล้ว`,
      'success'
    );
    await loadCatalog();
  } catch (error) {
    console.error('Save role permissions error:', error);
    setMessage(
      E.permissionMessage,
      error.message || 'บันทึกสิทธิ์ไม่สำเร็จ',
      'error'
    );
  } finally {
    E.savePermissions.disabled = E.permissionRole.value==='event_cashier';
  }
}

E.rows.addEventListener('click',event=>{
 const row=event.target.closest('tr[data-id]');if(!row||!E.rows.contains(row))return;
 openUserEditor(row.dataset.id);
});
E.editEmployeeForm.addEventListener('submit',saveUser);
E.closeEditEmployee.addEventListener('click',closeUserEditor);
E.cancelEditEmployee.addEventListener('click',closeUserEditor);
E.editEmployeeDialog.addEventListener('cancel',event=>{event.preventDefault();closeUserEditor();});
E.editEmployeeDialog.addEventListener('click',event=>{if(event.target===E.editEmployeeDialog)closeUserEditor();});
E.editEmployeeForm.querySelector('.reset-login-password').addEventListener('click',()=>openEmployeePassword(E.editEmployeeForm));
E.editEmployeeForm.querySelector('.delete-user').addEventListener('click',()=>openDeleteEmployee(E.editEmployeeForm));
E.reload.addEventListener('click', init);
E.search.addEventListener('input', renderUsers);
E.roleFilter.addEventListener('change', renderUsers);
E.statusFilter.addEventListener('change', renderUsers);
E.permissionRole.addEventListener('change', renderPermissionGrid);
E.savePermissions.addEventListener('click', saveRolePermissions);
E.createEmployeeBtn?.addEventListener('click', openCreateEmployee);
E.closeEmployeeDialog?.addEventListener('click', closeCreateEmployee);
E.cancelEmployeeBtn?.addEventListener('click', closeCreateEmployee);
E.createEmployeeForm?.addEventListener('submit', createEmployee);
E.newEmployeeCode?.addEventListener('input', updateNewLoginPreview);
E.createEmployeeDialog?.addEventListener('click', (event) => {
  if (event.target === E.createEmployeeDialog) closeCreateEmployee();
});

E.employeePasswordForm.addEventListener('submit',saveEmployeePassword);
E.cancelEmployeePassword.addEventListener('click',closeEmployeePassword);
E.employeePasswordDialog.addEventListener('cancel',event=>{event.preventDefault();closeEmployeePassword();});
E.deleteEmployeeForm.addEventListener('submit',deleteEmployee);
E.cancelDeleteEmployee.addEventListener('click',closeDeleteEmployee);
E.deleteEmployeeDialog.addEventListener('cancel',event=>{event.preventDefault();closeDeleteEmployee();});
E.createEmployeeDialog.addEventListener('cancel',event=>{event.preventDefault();closeCreateEmployee();});
init();

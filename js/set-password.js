(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let user = null, recoveryToken = null, verifyingRecovery = false, savingPassword = false, savingCashier = false;
  function message(id, text, error = false) {
    $(id).textContent = text;
    $(id).className = `message ${error ? 'error' : 'success'}`;
  }
  async function init() {
    if (!window.supabaseClient) throw new Error('ยังไม่ได้เชื่อมต่อระบบ กรุณาติดต่อผู้ดูแล');
    recoveryToken = new URLSearchParams(location.hash.slice(1)).get('recovery_token');
    if (recoveryToken) {
      $('accountLabel').textContent = 'ยืนยันลิงก์ตั้งรหัสผ่าน';
      $('recoveryPrompt').hidden = false;
      return;
    }
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    user = data?.session?.user;
    if (!user) throw new Error('ลิงก์ยังไม่ยืนยันหรือหมดอายุ กรุณาเปิดลิงก์ตั้งรหัสผ่านใหม่');
    $('accountLabel').textContent = user.email?.endsWith('@staff.tkn.local') ? user.email.split('@')[0].toUpperCase() : (user.email || 'บัญชีของคุณ');
    if(new URLSearchParams(location.search).get('change')==='1'){document.querySelector('h1').textContent='เปลี่ยนรหัสผ่าน';$('cancelPasswordChange').hidden=false;}
    $('passwordForm').hidden = false;
  }
  $('verifyRecovery').addEventListener('click', async () => {
    if (verifyingRecovery || !recoveryToken) return;
    verifyingRecovery = true;
    $('verifyRecovery').disabled = true;
    message('passwordMessage', 'กำลังยืนยันลิงก์...');
    try {
      const { data, error } = await supabaseClient.auth.verifyOtp({ token_hash: recoveryToken, type: 'recovery' });
      if (error || !data?.session?.user) throw error || new Error('ยืนยันบัญชีไม่สำเร็จ');
      history.replaceState(null, '', location.pathname + location.search);
      recoveryToken = null;
      $('recoveryPrompt').hidden = true;
      await init();
      message('passwordMessage', 'ยืนยันแล้ว กรุณากรอกและบันทึกรหัสผ่านใหม่');
    } catch {
      message('passwordMessage', 'ยืนยันลิงก์ไม่สำเร็จ ลิงก์อาจถูกใช้แล้วหรือหมดอายุ กรุณาเปิดลิงก์ใหม่', true);
    } finally {
      verifyingRecovery = false;
      $('verifyRecovery').disabled = false;
    }
  });
  async function showCashierSetup() {
    if (new URLSearchParams(location.search).get('onboarding') !== '1') return;
    try {
      const access = await supabaseClient.rpc('current_access_context');
      if (access.error) throw access.error;
      if (!access.data?.is_active || !['owner', 'admin'].includes(access.data.role)) return;
      const { data: branches, error } = await supabaseClient.from('branches').select('id,code,name').eq('is_active', true).order('sort_order');
      if (error) throw error;
      if (!branches?.length) throw new Error('ยังไม่มีสาขาที่เปิดใช้งาน');
      $('cashierBranch').replaceChildren(...branches.map(branch => new Option(branch.name, branch.id)));
      $('cashierName').value = access.data.full_name || user.email || '';
      $('employeeCode').required = true;
      $('cashierPin').required = true;
      $('cashierName').required = true;
      $('cashierSetup').hidden = false;
    } catch {
      message('cashierMessage', 'โหลดการตั้งค่า PIN ไม่สำเร็จ คุณเข้าใช้งานด้วยรหัสผ่านที่บันทึกแล้วและตั้งค่า PIN ในหน้าจัดการผู้ใช้ได้', true);
      $('cashierSetup').hidden = false;
      $('cashierForm').hidden = true;
    }
  }
  $('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (savingPassword) return;
    const password = $('newPassword').value;
    if ([...password].length < 6 || new TextEncoder().encode(password).length > 72 || password !== $('confirmPassword').value) {
      message('passwordMessage', 'กรุณากรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร ไม่เกิน 72 ไบต์ และยืนยันให้ตรงกัน', true);
      return;
    }
    savingPassword = true;
    $('savePassword').disabled = true;
    message('passwordMessage', 'กำลังบันทึกรหัสผ่าน...');
    let passwordSaved = false;
    try {
      const updated = await supabaseClient.auth.updateUser({ password });
      if (updated.error) throw updated.error;
      passwordSaved = true;
      $('newPassword').value = '';
      $('confirmPassword').value = '';
      $('passwordForm').hidden = true;
      message('passwordMessage', 'บันทึกรหัสผ่านแล้ว กำลังตรวจสอบการเข้าสู่ระบบ...');
      const verified = await supabaseClient.auth.signInWithPassword({ email: user.email, password });
      if (verified.error) throw verified.error;
      if (verified.data?.user?.id !== user.id) throw new Error('ยืนยันบัญชีไม่สำเร็จ');
      message('passwordMessage', 'บันทึกรหัสผ่านแล้ว และทดสอบเข้าสู่ระบบด้วยอีเมลสำเร็จ');
    } catch (error) {
      message('passwordMessage', passwordSaved
        ? 'บันทึกรหัสผ่านแล้ว แต่ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ กรุณากดเข้าใช้งานระบบเพื่อลองอีกครั้ง'
        : (error.message || 'บันทึกรหัสผ่านไม่สำเร็จ กรุณาลองอีกครั้ง'), true);
    } finally {
      savingPassword = false;
      $('savePassword').disabled = false;
      if (passwordSaved) {
        $('cancelPasswordChange').hidden=true;
        $('continueLink').hidden = false;
        await showCashierSetup();
      }
    }
  });
  $('cashierForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (savingCashier) return;
    if (!/^[0-9]{4,8}$/.test($('cashierPin').value) || !$('employeeCode').value.trim() || !$('cashierName').value.trim()) {
      message('cashierMessage', 'กรุณากรอกรหัสพนักงาน ชื่อผู้ขาย และ PIN ตัวเลข 4–8 หลัก', true);
      return;
    }
    savingCashier = true;
    $('saveCashier').disabled = true;
    message('cashierMessage', 'กำลังบันทึก PIN ผู้ขาย...');
    try {
      const { error } = await supabaseClient.rpc('admin_set_cashier_profile', {
        p_user_id: user.id, p_employee_code: $('employeeCode').value.trim(),
        p_display_name: $('cashierName').value.trim(), p_pin: $('cashierPin').value,
        p_branch_id: $('cashierBranch').value, p_max_discount_percent: 100,
        p_can_open_drawer: true, p_is_active: true
      });
      if (error) throw error;
      $('cashierPin').value = '';
      $('cashierForm').hidden = true;
      message('cashierMessage', 'บันทึก PIN ผู้ขายแล้ว พร้อมเปิดกะขาย');
    } catch (error) {
      message('cashierMessage', `บันทึก PIN ไม่สำเร็จ: ${error.message || 'กรุณาลองอีกครั้ง'} คุณยังเข้าใช้งานด้วยรหัสผ่านที่บันทึกแล้วได้`, true);
    } finally {
      savingCashier = false;
      $('saveCashier').disabled = false;
    }
  });
  init().catch(error => {
    $('accountLabel').textContent = 'ตั้งรหัสผ่านไม่สำเร็จ';
    message('passwordMessage', error.message, true);
  });
})();

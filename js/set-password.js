(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let user = null, onboarding = false, passwordSaved = false, saving = false;
  function message(text, error = false) {
    $('passwordMessage').textContent = text;
    $('passwordMessage').className = `message ${error ? 'error' : 'success'}`;
  }
  async function init() {
    if (!window.supabaseClient) throw new Error('ยังไม่ได้เชื่อมต่อระบบ กรุณาติดต่อผู้ดูแล');
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    user = data?.session?.user;
    if (!user) throw new Error('ลิงก์ยังไม่ยืนยันหรือหมดอายุ กรุณาเปิดลิงก์ตั้งรหัสผ่านใหม่');
    $('accountLabel').textContent = user.email || 'บัญชีของคุณ';
    const access = await supabaseClient.rpc('current_access_context');
    if (access.error) throw access.error;
    onboarding = new URLSearchParams(location.search).get('onboarding') === '1'
      && access.data?.is_active === true && ['owner', 'admin'].includes(access.data?.role);
    if (onboarding) {
      const { data: branches, error: branchError } = await supabaseClient.from('branches').select('id,code,name').eq('is_active', true).order('sort_order');
      if (branchError) throw branchError;
      if (!branches?.length) throw new Error('ยังไม่มีสาขาที่เปิดใช้งาน กรุณาติดต่อผู้ดูแล');
      for (const branch of branches) $('cashierBranch').add(new Option(branch.name, branch.id));
      $('cashierName').value = access.data.full_name || user.email || '';
      $('employeeCode').required = true;
      $('cashierPin').required = true;
      $('cashierName').required = true;
      $('cashierSetup').hidden = false;
    }
    $('passwordForm').hidden = false;
  }
  $('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const password = $('newPassword').value;
    if (!passwordSaved && (password.length < 12 || password !== $('confirmPassword').value)) {
      message('กรุณากรอกรหัสผ่านอย่างน้อย 12 ตัวอักษร และยืนยันให้ตรงกัน', true);
      return;
    }
    if (onboarding && (!/^[0-9]{4,8}$/.test($('cashierPin').value) || !$('employeeCode').value.trim() || !$('cashierName').value.trim())) {
      message('กรุณากรอกรหัสพนักงาน ชื่อผู้ขาย และ PIN ตัวเลข 4–8 หลัก', true);
      return;
    }
    saving = true;
    $('savePassword').disabled = true;
    message('กำลังบันทึก...');
    try {
      if (!passwordSaved) {
        const { error } = await supabaseClient.auth.updateUser({ password });
        if (error) throw error;
        passwordSaved = true;
        $('newPassword').value = '';
        $('confirmPassword').value = '';
        $('newPassword').disabled = true;
        $('confirmPassword').disabled = true;
      }
      if (onboarding) {
        const { error } = await supabaseClient.rpc('admin_set_cashier_profile', {
          p_user_id: user.id, p_employee_code: $('employeeCode').value.trim(),
          p_display_name: $('cashierName').value.trim(), p_pin: $('cashierPin').value,
          p_branch_id: $('cashierBranch').value, p_max_discount_percent: 100,
          p_can_open_drawer: true, p_is_active: true
        });
        if (error) throw error;
      }
      $('cashierPin').value = '';
      $('passwordForm').hidden = true;
      $('continueLink').hidden = false;
      message('บันทึกแล้ว พร้อมเข้าใช้งานระบบ');
    } catch (error) {
      message(error.message || 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง', true);
    } finally {
      saving = false;
      $('savePassword').disabled = false;
    }
  });
  init().catch(error => {
    $('accountLabel').textContent = 'ตั้งรหัสผ่านไม่สำเร็จ';
    $('continueLink').hidden = false;
    message(error.message, true);
  });
})();

(() => {
  'use strict';
  if(window.__tknAppShellInitialized)return;
  window.__tknAppShellInitialized=true;

  const VERSION = globalThis.TKN_APP_VERSION || '5.50.1';
  const COMPANY_DEFAULT = 'เถ้าแก่น้อย ชลบุรี';
  let COMPANY = COMPANY_DEFAULT;
  let BRANDING = {
    company_name: COMPANY_DEFAULT,
    company_short_name: COMPANY_DEFAULT,
    app_name: 'ระบบบริหารร้านเถ้าแก่น้อย ชลบุรี',
    app_short_name: COMPANY_DEFAULT,
    logo_url: './assets/tkn-company-logo.png',
    theme_color: '#c8101e',
    install_message: 'ติดตั้งระบบไว้บนหน้าจอหลักเพื่อเปิดใช้งานได้รวดเร็วขึ้น'
  };
  const SESSION_CACHE_KEY = 'tkn_access_context_v3';
  const SHARED_CACHE_KEY = 'tkn_access_context_shared_v4';
  const SHARED_CACHE_TTL = 5 * 60_000;
  const ACCESS_RPC = 'current_access_context';
  const currentPage = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // v5.31.23 — capture installability before async branding/auth work starts.
  // beforeinstallprompt can be dispatched before the shell is mounted; keeping it
  // at module scope prevents the install opportunity from being lost.
  const PWA_INSTALL = {
    deferredPrompt: null,
    installed: false,
    serviceWorkerReady: false,
    serviceWorkerError: null,
    promptSeenAt: 0
  };

  function dispatchPwaState(reason) {
    try {
      window.dispatchEvent(new CustomEvent('tkn:pwa-state', {
        detail: {
          reason,
          installable: Boolean(PWA_INSTALL.deferredPrompt),
          installed: PWA_INSTALL.installed,
          serviceWorkerReady: PWA_INSTALL.serviceWorkerReady,
          serviceWorkerError: PWA_INSTALL.serviceWorkerError ? String(PWA_INSTALL.serviceWorkerError.message || PWA_INSTALL.serviceWorkerError) : ''
        }
      }));
    } catch {}
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    PWA_INSTALL.deferredPrompt = event;
    PWA_INSTALL.promptSeenAt = Date.now();
    dispatchPwaState('beforeinstallprompt');
  });

  window.addEventListener('appinstalled', () => {
    PWA_INSTALL.installed = true;
    PWA_INSTALL.deferredPrompt = null;
    dispatchPwaState('appinstalled');
  });

  const PUBLIC_PAGES = new Set(window.TKNShellLayout?.publicPages||['index.html', 'offline.html']);
  const PRINT_PAGES = new Set(window.TKNShellLayout?.printPages||[
    'receipt.html', 'phase-9-2-reprint-receipt.html',
    'sales-return-receipt.html'
  ]);
  const SKIP_SHELL = new Set([...PUBLIC_PAGES, ...PRINT_PAGES]);

  function applyShellBranding(data){
    if(!data)return;BRANDING={...BRANDING,...data};COMPANY=BRANDING.company_short_name||BRANDING.company_name||COMPANY_DEFAULT;
    document.querySelectorAll('.tkn-shell-brand,.tkn-mobile-brand').forEach(link=>{
      if(link.getAttribute('aria-label')!==COMPANY)link.setAttribute('aria-label',COMPANY);
      const img=link.querySelector('img'),logo=BRANDING.logo_url||'./assets/tkn-company-logo.png';
      if(img){if(img.getAttribute('src')!==logo)img.setAttribute('src',logo);if(img.alt!==COMPANY)img.alt=COMPANY;}
    });
  }
  window.addEventListener('tkn:branding-ready',event=>applyShellBranding(event.detail));

  const ICONS = Object.freeze({
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5v8a1.5 1.5 0 0 1-1.5 1.5h-5v-6h-5v6h-5A1.5 1.5 0 0 1 3 19.5z"/></svg>',
    pos: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-1.2 5.5a3 3 0 0 1-2.9 2.4H8.1a3 3 0 0 1-2.9-2.4z"/><path d="M6 13v7h12v-7M9 20v-4h6v4"/></svg>',
    scan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><path d="M8 8h3v3H8zM13 8h3v3h-3zM8 13h3v3H8zM13 13h1v1h-1zM16 13h1v3h-3v-1"/></svg>',
    box: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 7 8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10"/></svg>',
    products: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10l4 4v12H5z"/><path d="M15 4v5h5M8 13h8M8 17h6"/></svg>',
    warehouse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 9 9-5 9 5v11H3z"/><path d="M7 12h10v8H7zM10 12v8M14 12v8"/></svg>',
    receive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M12 3v10M8 9l4 4 4-4"/></svg>',
    issue: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M12 21V11M8 15l4-4 4 4"/></svg>',
    transfer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3"/></svg>',
    count: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v3H7zM5 5h14v16H5z"/><path d="m8 13 2 2 5-5M8 18h8"/></svg>',
    supplier: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h12v10H3zM15 11h4l2 3v4h-6z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>',
    import: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 11l4 4 4-4"/><path d="M4 17v3h16v-3"/></svg>',
    shopee: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8h12l1 13H5zM9 8V6a3 3 0 0 1 6 0v2"/><path d="M9 13c1.5-1 4.5-1 6 0-1 3-5 4-6 0z"/></svg>',
    lazada: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 7 8-4 8 4v10l-8 4-8-4z"/><path d="m8 10 4 2 4-2M12 12v5"/></svg>',
    bill: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>',
    history: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6"/><path d="M4 4v4.6h4.6M12 8v5l3 2"/></svg>',
    report: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10h4v10zM10 20V4h4v16zM16 20v-7h4v7z"/></svg>',
    promotion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7l11 11-7 7L3 10z"/><circle cx="7" cy="7" r="1"/><path d="m11 12 5 5m0-5-5 5"/></svg>',
    return: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4 12l5 5"/><path d="M5 12h9a5 5 0 0 1 5 5v2"/></svg>',
    member: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M17 7v6M14 10h6"/></svg>',
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M2 20a6 6 0 0 1 12 0M14 15a5 5 0 0 1 7 4"/></svg>',
    audit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h4"/><circle cx="18" cy="18" r="3"/></svg>',
    hardware: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M6 17H4V9h16v8h-2"/><path d="M7 14h10v7H7zM17 11h.01"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H3v-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1z"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/></svg>',
    install: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 11l4 4 4-4"/><path d="M5 19h14"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>'
  });

  const ROUTES = Object.freeze([
    { key:'dashboard', group:'งานหลัก', label:'หน้าหลัก', short:'หน้าหลัก', href:'./dashboard.html', icon:'home', any:['dashboard.view'], pages:['dashboard.html'] },
    { key:'pos', group:'งานหลัก', label:'POS / ขายหน้าร้าน', short:'ขาย', search:'ขาย Event ขายนอกสถานที่', href:'./pos.html', icon:'pos', any:['pos.use'], pages:['pos.html'] },
    { key:'eventPos', group:'งานหลัก', label:'Event POS / ขายนอกสถานที่', short:'Event', href:'./event-pos.html?choose=1', icon:'pos', any:['pos.sell','inventory.transfer','event.pos.use','event.access.assign'], pages:['event-pos.html'] },
    { key:'scan', group:'งานหลัก', label:'ตรวจสต็อก / เบิกกล่อง', short:'สต็อก', href:'./mobile-stock-check.html', icon:'scan', any:['inventory.view','inventory.issue','inventory.transfer','inventory.receive','inventory.box_transfer','product.manage'], pages:['mobile-stock-check.html','scanner.html'] },
    { key:'sortPack', group:'งานหลัก', label:'แยกสินค้า / ปิดกล่อง', short:'แยกสินค้า', href:'./sort-pack-qr.html', icon:'box', any:['product.manage'], pages:['sort-pack-qr.html'] },
    { key:'box', group:'งานหลัก', label:'Box QR / จัดกล่อง', short:'Box QR', href:'./box-qr-stock.html', icon:'box', any:['product.manage'], pages:['box-qr-stock.html'] },

    { key:'products', group:'สินค้าและคลัง', label:'จัดการสินค้า', short:'สินค้า', href:'./products-admin.html', icon:'products', any:['product.manage'], pages:['products-admin.html','categories-admin.html'] },
    { key:'promotions', group:'สินค้าและคลัง', label:'โปรโมชั่นสินค้า', short:'โปรโมชั่น', href:'./stock-promotions.html', icon:'promotion', any:['product.manage'], pages:['stock-promotions.html'] },
    { key:'labels', group:'สินค้าและคลัง', label:'พิมพ์ QR / ป้ายสินค้า', short:'พิมพ์ป้าย', href:'./print-labels.html', icon:'scan', any:['inventory.view'], pages:['print-labels.html'] },
    { key:'inventory', group:'สินค้าและคลัง', label:'คลังสินค้า', short:'คลัง', href:'./inventory-operations.html', icon:'warehouse', any:['inventory.view'], pages:['inventory-operations.html','transactions.html','branch-stock.html','product-stock-admin.html'] },
    { key:'stockIntake', group:'สินค้าและคลัง', label:'ตรวจรับเข้าสต็อก', short:'ตรวจรับ', href:'./stock-intake.html', icon:'receive', any:['inventory.receive'], pages:['stock-intake.html'] },

    { key:'import', group:'Marketplace / นำเข้า', label:'Import / Export', short:'นำเข้า', href:'./import-export.html', icon:'import', any:['product.manage'], pages:['import-export.html'] },
    { key:'shopee', group:'Marketplace / นำเข้า', label:'นำเข้า Shopee', short:'Shopee', href:'./shopee-import.html', icon:'shopee', any:['product.manage'], pages:['shopee-import.html'] },
    { key:'lazada', group:'Marketplace / นำเข้า', label:'นำเข้า Lazada', short:'Lazada', href:'./lazada-import.html', icon:'lazada', any:['product.manage'], pages:['lazada-import.html'] },
    { key:'manualImport', group:'Marketplace / นำเข้า', label:'นำเข้าสินค้าด้วยตนเอง', short:'นำเข้าเอง', href:'./manual-product-import.html', icon:'products', any:['product.manage'], pages:['manual-product-import.html'] },

    { key:'billSearch', group:'รายงานและตรวจสอบ', label:'ค้นหาบิลย้อนหลัง', short:'ค้นหาบิล', href:'./phase-9-2-bill-search.html', icon:'bill', any:['pos.search_bill','bill.view'], pages:['phase-9-2-bill-search.html','phase-9-2-reprint-receipt.html','phase-9-2-void-bill.html'] },
    { key:'salesHistory', group:'รายงานและตรวจสอบ', label:'ประวัติการขาย', short:'ประวัติขาย', href:'./sales-history.html', icon:'history', any:['report.view','reports.view','pos.search_bill'], pages:['sales-history.html'] },
    { key:'reports', group:'รายงานและตรวจสอบ', label:'รายงาน', short:'รายงาน', href:'./reports.html', icon:'report', any:['report.view','reports.view'], pages:['reports.html','sales-return-report.html'] },
    { key:'returns', group:'รายงานและตรวจสอบ', label:'คืนสินค้า / ประวัติคืน', short:'คืนสินค้า', href:'./sales-return.html', icon:'return', any:['pos.return_create','report.view','reports.view'], pages:['sales-return.html','sales-return-history.html'] },

    { key:'members', group:'สมาชิกและผู้ดูแล', label:'สมาชิก', short:'สมาชิก', href:'./members.html', icon:'member', any:['member.view','member.create','member.apply','member.history','pos.sell'], pages:['members.html','member-history.html','pos-member.html'] },
    { key:'users', group:'สมาชิกและผู้ดูแล', label:'สิทธิ์ผู้ใช้งาน', short:'ผู้ใช้งาน', search:'สร้างผู้ใช้ สร้างบัญชี ผู้ใช้และสิทธิ์ จัดการผู้ใช้', href:'./users-admin.html', icon:'users', any:['user.manage'], pages:['users-admin.html'] },
    { key:'settings', group:'สมาชิกและผู้ดูแล', label:'ตั้งค่าระบบ', short:'ตั้งค่า', href:'./system-settings.html', icon:'settings', any:['user.manage'], pages:['system-settings.html'] },
    { key:'audit', group:'สมาชิกและผู้ดูแล', label:'Audit Log', short:'Audit', href:'./audit-log.html', icon:'audit', any:['audit.view'], pages:['audit-log.html'] },
    { key:'hardware', group:'สมาชิกและผู้ดูแล', label:'ตั้งค่าเครื่องพิมพ์', short:'เครื่องพิมพ์', href:'./hardware-settings.html', icon:'hardware', any:['hardware.manage','user.manage'], pages:['hardware-settings.html'] },
    { key:'password', group:'บัญชีของฉัน', label:'เปลี่ยนรหัสผ่าน', short:'รหัสผ่าน', href:'./set-password.html?change=1', icon:'settings', any:[], pages:['set-password.html'] }
  ]);

  const PAGE_NAMES = Object.freeze({
    'dashboard.html':'หน้าหลัก', 'pos.html':'ขายหน้าร้าน', 'pos-box-sale.html':'ขายหน้าร้าน', 'pos-member.html':'สมาชิกใน POS',
    'mobile-stock-check.html':'ตรวจสต็อก / เบิกกล่อง', 'sort-pack-qr.html':'แยกสินค้าและปิดกล่อง', 'scanner.html':'สแกน', 'box-qr-stock.html':'Box QR',
    'products-admin.html':'จัดการสินค้า', 'categories-admin.html':'หมวดสินค้า', 'product-stock-admin.html':'สต็อกสินค้า', 'stock-promotions.html':'โปรโมชั่นสินค้า',
    'inventory-operations.html':'คลังสินค้า', 'receive.html':'รับสินค้า', 'issue.html':'เบิกสินค้า',
    'transfer-create.html':'สร้างใบโอน', 'transfer-receive.html':'รับโอน', 'transfer-history.html':'ประวัติโอน',
    'transactions.html':'รายการเคลื่อนไหว', 'stock-count.html':'ตรวจนับสต็อก', 'stock-count-history.html':'ประวัติตรวจนับ',
    'stock-alerts.html':'แจ้งเตือนสต็อก', 'reports.html':'รายงาน', 'sales-history.html':'ประวัติการขาย',
    'phase-9-2-bill-search.html':'ค้นหาบิลย้อนหลัง', 'import-export.html':'นำเข้า / ส่งออก',
    'shopee-import.html':'นำเข้า Shopee', 'lazada-import.html':'นำเข้า Lazada',
    'manual-product-import.html':'นำเข้าสินค้าด้วยตนเอง', 'hardware-settings.html':'ตั้งค่าเครื่องพิมพ์',
    'users-admin.html':'สิทธิ์ผู้ใช้งาน', 'system-settings.html':'ตั้งค่าระบบ', 'audit-log.html':'Audit Log', 'members.html':'สมาชิก',
    'member-history.html':'ประวัติสมาชิก', 'suppliers.html':'ผู้ขาย / จัดซื้อ', 'purchase-order-create.html':'สร้างใบสั่งซื้อ',
    'purchase-order-history.html':'ประวัติใบสั่งซื้อ', 'sales-return.html':'คืนสินค้า',
    'sales-return-history.html':'ประวัติคืนสินค้า', 'sales-return-report.html':'รายงานคืนสินค้า'
  });

  function parseJson(value, fallback = null) {
    try { return JSON.parse(value); } catch { return fallback; }
  }

  function normalizePermissions(value) {
    if (Array.isArray(value)) return value.map(String);
    if (value && typeof value === 'object') return Object.keys(value).filter(key => value[key]);
    return [];
  }

  function normalizeAccess(value) {
    const access = Array.isArray(value) ? value[0] : value;
    if (!access || typeof access !== 'object' || !access.user_id) return null;
    return {
      ...access,
      role: String(access.role || '').trim().toLowerCase() || 'staff',
      permissions: normalizePermissions(access.permissions)
    };
  }

  function readCache(storage, key, { maxAge = SHARED_CACHE_TTL, userId = null } = {}) {
    const cached = parseJson(storage.getItem(key), null);
    const access = normalizeAccess(cached?.data);
    const savedAt = Number(cached?.savedAt || 0);
    if (!access || !savedAt || Date.now() - savedAt > maxAge) return null;
    if (userId && access.user_id !== userId) return null;
    return access;
  }

  function persistedAuthUserId() {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index) || '';
      if (!key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const stored = parseJson(localStorage.getItem(key), null);
      const userId = stored?.user?.id || stored?.session?.user?.id || stored?.currentSession?.user?.id || stored?.data?.session?.user?.id;
      if (userId) return userId;
    }
    return null;
  }

  function saveAccess(rawAccess) {
    const access = normalizeAccess(rawAccess);
    if (!access) return null;
    const packet = JSON.stringify({ savedAt: Date.now(), data: access });
    sessionStorage.setItem(SESSION_CACHE_KEY, packet);
    localStorage.setItem(SHARED_CACHE_KEY, packet);
    sessionStorage.setItem('tkn_user_role', access.role);
    sessionStorage.setItem('tkn_permissions', JSON.stringify(access.permissions));
    sessionStorage.setItem('tkn_current_actor', access.full_name || access.email || access.user_id);
    window.TKNCurrentAccess = access;
    window.dispatchEvent(new CustomEvent('tkn:access-ready', { detail: access }));
    return access;
  }

  function clearAccessCache() {
    window.TKNAuthGuard?.clearAccessCache?.();
    sessionStorage.removeItem(SESSION_CACHE_KEY);
    sessionStorage.removeItem('tkn_user_role');
    sessionStorage.removeItem('tkn_permissions');
    sessionStorage.removeItem('tkn_current_actor');
    localStorage.removeItem(SHARED_CACHE_KEY);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const absolute = new URL(src, location.href).href;
      const existing = [...document.scripts].find(script => script.src === absolute);
      if (existing) {
        if (window.supabaseClient) resolve();
        else {
          existing.addEventListener('load', resolve, { once:true });
          existing.addEventListener('error', reject, { once:true });
        }
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`โหลดสคริปต์ไม่สำเร็จ: ${src}`));
      document.head.appendChild(script);
    });
  }

  async function ensureSupabaseClient(timeoutMs = 2400) {
    const startedAt = Date.now();
    while (!window.supabaseClient && Date.now() - startedAt < timeoutMs) await sleep(40);
    if (window.supabaseClient) return window.supabaseClient;
    try {
      if (!window.supabase?.createClient) await loadScript('./js/vendor/supabase-2.120.0.js');
      if (!window.TKN_SUPABASE_CONFIG) await loadScript('./js/supabase-settings.js?v=clean-1');
      if (!window.supabaseClient) await loadScript('./js/supabase-config.js?v=clean-1');
    } catch (error) {
      console.warn('App shell Supabase bootstrap failed:', error);
    }
    return window.supabaseClient || null;
  }

  async function loadBranding() {
    try {
      await ensureSupabaseClient();
      if (!window.TKNBranding) await loadScript('./js/tkn-branding-v5-31-22.js?v=5.31.22');
      if (window.TKNBranding?.load) {
        BRANDING = await window.TKNBranding.load();
        COMPANY = BRANDING.company_short_name || BRANDING.company_name || COMPANY_DEFAULT;
      }
    } catch (error) {
      console.warn('App shell branding load failed:', error);
    }
    return BRANDING;
  }

  async function getSession(client) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const { data, error } = await client.auth.getSession();
        if (error) lastError = error;
        if (data?.session?.user?.id) return data.session;
      } catch (error) { lastError = error; }
      if (attempt < 2) await sleep(180);
    }
    if (lastError) console.warn('App shell session lookup failed:', lastError);
    return null;
  }

  async function decorateEmployeeAccess(client, rawAccess) {
    const access = normalizeAccess(rawAccess);
    if (!access) return null;
    const identity = String(access.full_name || access.email || '').toLowerCase();
    if (!identity.endsWith('@staff.tkn.local')) return access;
    try {
      const { data, error } = await client
        .from('cashier_profiles')
        .select('display_name,employee_code,branch_id')
        .eq('user_id', access.user_id)
        .maybeSingle();
      if (!error && data) {
        return {
          ...access,
          full_name: data.display_name || data.employee_code || access.full_name,
          employee_code: data.employee_code || access.employee_code || '',
          branch_id: access.branch_id || data.branch_id || null
        };
      }
    } catch (error) {
      console.warn('Employee identity decoration failed:', error);
    }
    return access;
  }

  async function fetchAccess(client, session) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await (window.TKNAccessRequests?.read(client,session,{force:attempt>0}) || client.rpc(ACCESS_RPC));
        if ((await getSession(client))?.user?.id !== session.user.id) return null;
        const access = normalizeAccess(result.data);
        if (!result.error && access?.user_id === session.user.id) {
          if (access.is_active !== true) {
            clearAccessCache();
            try { await client.auth.signOut(); } catch {}
            location.replace('./index.html');
            return null;
          }
          const decorated = await decorateEmployeeAccess(client, access);
          if ((await getSession(client))?.user?.id !== session.user.id) return null;
          return saveAccess(decorated);
        }
        lastError = result.error || new Error('ข้อมูลสิทธิ์ไม่ตรงกับผู้ใช้งานปัจจุบัน');
      } catch (error) { lastError = error; }
      if (attempt < 2) await sleep(220);
    }
    if (lastError) console.warn('App shell access lookup failed:', lastError);
    return null;
  }

  let refreshEventAccessNeeded=false;
  async function resolveAccess() {
    const eventUserId=currentPage==='event-pos.html'?persistedAuthUserId():null;
    if(eventUserId){
      // Event navigation uses the last verified identity while its prepared terminal is offline.
      // Actual Event sales continue to use the existing device/assignment checks.
      const cached=readCache(localStorage,SHARED_CACHE_KEY,{userId:eventUserId,maxAge:Infinity})||readCache(sessionStorage,SESSION_CACHE_KEY,{userId:eventUserId,maxAge:Infinity});
      if(cached){refreshEventAccessNeeded=navigator.onLine;return cached;}
      if(!navigator.onLine)return {user_id:eventUserId,role:'staff',full_name:'ผู้ใช้งาน Event',is_active:true,event_only:true,permissions:['event.pos.use']};
    }
    const persistedUserId = persistedAuthUserId();
    const guardCache = persistedUserId ? normalizeAccess(window.TKNAuthGuard?.getCachedAccess?.({ userId:persistedUserId })) : null;
    if (guardCache) return saveAccess(guardCache);
    const sharedBeforeNetwork = persistedUserId ? readCache(localStorage, SHARED_CACHE_KEY, { userId:persistedUserId }) : null;
    if (sharedBeforeNetwork) return saveAccess(sharedBeforeNetwork);
    const client = await ensureSupabaseClient();
    if (!client?.auth?.getSession || !client?.rpc) {
      return persistedUserId ? readCache(localStorage, SHARED_CACHE_KEY, { userId:persistedUserId }) || readCache(sessionStorage, SESSION_CACHE_KEY, { userId:persistedUserId }) : null;
    }
    const session = await getSession(client);
    if (!session?.user?.id) {
      clearAccessCache();
      return null;
    }
    const access = await fetchAccess(client, session);
    if ((await getSession(client))?.user?.id !== session.user.id) return null;
    return access || readCache(localStorage, SHARED_CACHE_KEY, { userId:session.user.id });
  }

  function isAdmin(access) {
    return ['owner','admin'].includes(String(access?.role || '').toLowerCase());
  }

  function can(access, permission) {
    if (!permission) return true;
    if (isAdmin(access)) return true;
    const permissions = new Set(normalizePermissions(access?.permissions));
    if (permission === 'report.view') return permissions.has('report.view') || permissions.has('reports.view');
    if (permission === 'reports.view') return permissions.has('reports.view') || permissions.has('report.view');
    if (permission === 'pos.search_bill') return permissions.has('pos.search_bill') || permissions.has('bill.view');
    if (permission === 'hardware.manage') return permissions.has('hardware.manage') || permissions.has('user.manage');
    return permissions.has(permission);
  }

  function canRoute(access, route) {
    if(access?.event_only||access?.role==='event_cashier')return ['eventPos','password'].includes(route?.key);
    return !route?.any?.length || route.any.some(permission => can(access, permission));
  }

  function allowedRoutes(access) {
    const routes=ROUTES.filter(route=>canRoute(access,route));
    const counter=routes.find(route=>route.key==='pos'),event=routes.find(route=>route.key==='eventPos');
    const sales=counter||event;
    return routes.filter(route=>route.key!=='eventPos'&&route.key!=='pos').concat(sales?[{...ROUTES.find(route=>route.key==='pos'),href:sales.href,pages:['pos.html','event-pos.html']}]:[]).sort((a,b)=>ROUTES.findIndex(route=>route.key===a.key)-ROUTES.findIndex(route=>route.key===b.key));
  }

  function routeForPage(page = currentPage) {
    return ROUTES.find(route => route.pages.includes(page)) || null;
  }

  function roleLabel(access) {
    if (access?.role_name_th) return access.role_name_th;
    return ({
      owner:'เจ้าของกิจการ', admin:'ผู้ดูแลระบบ', secretary:'เลขานุการ', manager:'ผู้จัดการ',
      supervisor:'หัวหน้างาน', warehouse:'คลังสินค้า', sales:'ฝ่ายขาย', cashier:'แคชเชียร์',
      accounting:'บัญชี', staff:'พนักงาน'
    })[access?.role] || access?.role || 'ผู้ใช้งาน';
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;'
    })[character]);
  }

  function pageTitle() {
    if (PAGE_NAMES[currentPage]) return PAGE_NAMES[currentPage];
    const h1 = [...document.querySelectorAll('h1')].find(node => node.textContent?.trim());
    return h1?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 42) || 'ระบบบริหารร้านค้า';
  }

  function isHome() {
    return currentPage === 'dashboard.html';
  }

  function isStandalone() {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function safeBack() {
    if (isHome()) return;
    if (window.TKNSafeBack?.go) {
      window.TKNSafeBack.go({ fallback:'./dashboard.html' });
      return;
    }
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      if (history.length > 1 && ref?.origin === location.origin) {
        history.back();
        return;
      }
    } catch {}
    location.href = './dashboard.html';
  }

  async function signOut() {
    const eventLogout=currentPage==='event-pos.html'?document.getElementById('eventLogout'):null;
    if(eventLogout?.onclick){eventLogout.click();return;}
    try {
      const client = await ensureSupabaseClient();
      await client?.auth?.signOut?.();
    } catch (error) {
      console.warn('Sign out warning:', error);
    } finally {
      clearAccessCache();
      sessionStorage.clear();
      localStorage.removeItem('tkn_cashier_unlock');
      location.replace('./index.html');
    }
  }

  function toast(message, duration = 2600) {
    let node = document.querySelector('.tkn-app-toast');
    if (!node) {
      node = document.createElement('div');
      node.className = 'tkn-app-toast';
      node.setAttribute('role', 'status');
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.classList.add('is-visible');
    clearTimeout(node._tknTimer);
    node._tknTimer = setTimeout(() => node.classList.remove('is-visible'), duration);
  }

  function routeLink(route, { compact = false } = {}) {
    const link = document.createElement('a');
    link.href = route.href;
    link.dataset.routeKey = route.key;
    link.className = compact ? 'tkn-shell-dock-item' : 'tkn-shell-menu-item';
    if (route.pages.includes(currentPage)) { link.classList.add('active'); link.setAttribute('aria-current','page'); }
    link.innerHTML = `<span class="tkn-shell-icon">${ICONS[route.icon] || ICONS.products}</span><span>${compact ? route.short : route.label}</span>`;
    return link;
  }

  function groupRoutes(routes) {
    const grouped = new Map();
    routes.forEach(route => {
      if (!grouped.has(route.group)) grouped.set(route.group, []);
      grouped.get(route.group).push(route);
    });
    return grouped;
  }

  function renderDesktopSidebar(access, routes) {
    const sidebar = document.createElement('aside');
    sidebar.className = 'tkn-desktop-sidebar no-print';
    sidebar.setAttribute('aria-label', 'เมนูระบบ');
    sidebar.innerHTML = `
      <a class="tkn-shell-brand" href="./dashboard.html" aria-label="${COMPANY}">
        <img src="${escapeHtml(BRANDING.logo_url || `./assets/tkn-company-logo.png?v=${VERSION}`)}" alt="${escapeHtml(COMPANY)}">
      </a>
      <div class="tkn-shell-user">
        <span class="tkn-shell-avatar" aria-hidden="true">${escapeHtml((access.full_name || access.email || 'U').trim().charAt(0).toUpperCase())}</span>
        <span><strong>${escapeHtml(access.full_name || access.email || 'ผู้ใช้งาน')}</strong><small>${escapeHtml(roleLabel(access))}</small></span>
      </div>
      <div class="tkn-shell-desktop-menu"></div>
      <div class="tkn-shell-sidebar-footer">
        <button class="tkn-shell-menu-item tkn-logout-btn" type="button"><span class="tkn-shell-icon">${ICONS.logout}</span><span>ออกจากระบบ</span></button>
      </div>`;
    const menu = sidebar.querySelector('.tkn-shell-desktop-menu');
    groupRoutes(routes).forEach((groupItems, groupName) => {
      const section = document.createElement('section');
      section.className = 'tkn-shell-menu-group';
      section.innerHTML = `<h2>${escapeHtml(groupName)}</h2>`;
      groupItems.forEach(route => section.appendChild(routeLink(route)));
      menu.appendChild(section);
    });
    addMenuSearch(sidebar,menu,'.tkn-shell-menu-group','tknDesktopMenuSearch');
    sidebar.querySelector('.tkn-logout-btn').addEventListener('click', signOut);
    document.body.prepend(sidebar);
    const scrollKey='tkn_shell_menu_scroll:'+access.user_id;
    try{const saved=Number(sessionStorage.getItem(scrollKey));if(Number.isFinite(saved)&&saved>=0)menu.scrollTop=saved;}catch{}
    const savePosition=()=>{if(menu.dataset.filtered==='true')return;try{sessionStorage.setItem(scrollKey,String(menu.scrollTop));}catch{}};
    menu.addEventListener('scroll',savePosition,{passive:true});menu.addEventListener('click',savePosition);window.addEventListener('beforeunload',savePosition,{once:true});
  }

  function addMenuSearch(parent,menu,groupSelector,id){
    const field=document.createElement('div');field.className='tkn-menu-search';
    field.innerHTML=`<label for="${id}">ค้นหาเมนู <kbd>Ctrl K</kbd></label><input id="${id}" type="search" placeholder="ขาย สต็อก โปรโมชั่น…" autocomplete="off" enterkeyhint="search" aria-label="ค้นหาเมนูระบบ">`;
    parent.insertBefore(field,menu);const input=field.querySelector('input'),empty=document.createElement('p');empty.className='tkn-menu-empty';empty.textContent='ไม่พบเมนูที่ตรงคำค้น';empty.hidden=true;empty.setAttribute('role','status');menu.append(empty);
    let previousScroll=0;
    const visibleLinks=()=>[...menu.querySelectorAll('a[data-route-key]')].filter(link=>!link.hidden);
    function filter(){
      const query=input.value.trim().toLocaleLowerCase('th-TH');
      if(query&&menu.dataset.filtered!=='true')previousScroll=menu.scrollTop;menu.dataset.filtered=String(!!query);
      for(const group of menu.querySelectorAll(groupSelector)){
        const links=[...group.querySelectorAll('a[data-route-key]')];
        for(const link of links){const route=ROUTES.find(item=>item.key===link.dataset.routeKey);const content=[route?.label,route?.short,route?.search,route?.group,route?.key,...(route?.pages||[])].join(' ').toLocaleLowerCase('th-TH');link.hidden=!!query&&!content.includes(query);}
        group.hidden=!links.some(link=>!link.hidden);
      }
      empty.hidden=visibleLinks().length>0;if(query)menu.scrollTop=0;else menu.scrollTop=previousScroll;
    }
    input.addEventListener('input',filter);input.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&input.value){event.preventDefault();event.stopPropagation();input.value='';filter();}
      else if(event.key==='ArrowDown'){event.preventDefault();visibleLinks()[0]?.focus();}
      else if(event.key==='Enter'){const links=visibleLinks();if(input.value.trim()&&links.length===1){event.preventDefault();links[0].click();}}
    });return input;
  }

  function renderQuickActions(routes){
    const host=document.getElementById('appArea');if(!isHome()||!host||document.getElementById('tknQuickActions'))return;
    const tasks=[['pos.html','POS / ขาย','หน้าร้าน / Event'],['mobile-stock-check.html','เช็คสต็อก','ค้นหาหรือสแกนสินค้า'],['stock-promotions.html','โปรโมชั่น','ตั้งราคาสินค้า'],['stock-intake.html','รับสินค้า','ตรวจรับเข้าคลัง'],['sort-pack-qr.html','แยก / ปิดกล่อง','สแกนและจัดสินค้า']].map(([page,label,detail])=>({route:routes.find(route=>route.pages.includes(page)),label,detail})).filter(task=>task.route);
    if(!tasks.length)return;const section=document.createElement('section');section.id='tknQuickActions';section.className='tkn-quick-actions';section.setAttribute('aria-label','ทางลัดงานที่ใช้บ่อย');
    section.innerHTML='<div class="tkn-quick-actions-title"><h2>เริ่มทำงาน</h2><span>เลือกงานที่ต้องการ</span></div><nav aria-label="ทางลัดงานหลัก"></nav>';
    const nav=section.querySelector('nav');for(const {route,label,detail} of tasks){const link=document.createElement('a');link.className='tkn-quick-action';link.href=route.href;link.dataset.routeKey=route.key;link.innerHTML=`<span class="tkn-shell-icon">${ICONS[route.icon]||ICONS.products}</span><span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(detail)}</small></span>`;nav.append(link);}host.prepend(section);
  }

  function renderMobileTopbar() {
    const header = document.createElement('header');
    header.className = `tkn-mobile-topbar no-print${isHome() ? ' is-home' : ''}`;
    header.innerHTML = `
      ${isHome() ? '' : `<button class="tkn-mobile-back" type="button" aria-label="ย้อนกลับ" title="ย้อนกลับ"><span class="tkn-shell-icon">${ICONS.back}</span></button>`}
      <a class="tkn-mobile-brand" href="./dashboard.html" aria-label="${COMPANY}">
        <img src="${escapeHtml(BRANDING.logo_url || `./assets/tkn-company-logo.png?v=${VERSION}`)}" alt="${escapeHtml(COMPANY)}">
      </a><button class="tkn-mobile-menu" type="button" data-tkn-menu-button aria-label="เปิดเมนู" aria-haspopup="dialog" aria-expanded="false"><span class="tkn-shell-icon">${ICONS.more}</span></button>`;
    header.querySelector('.tkn-mobile-back')?.addEventListener('click', safeBack);
    document.body.prepend(header);
  }

  function renderLauncher(access, routes) {
    const launcher = document.createElement('div');
    launcher.className = 'tkn-app-launcher no-print';
    launcher.setAttribute('aria-hidden', 'true');
    launcher.innerHTML = `
      <section class="tkn-app-launcher-sheet" role="dialog" aria-modal="true" aria-label="เมนูระบบ">
        <div class="tkn-app-launcher-head">
          <div class="tkn-launcher-profile">
            <span class="tkn-shell-avatar" aria-hidden="true">${escapeHtml((access.full_name || access.email || 'U').trim().charAt(0).toUpperCase())}</span>
            <span><strong>${escapeHtml(access.full_name || access.email || 'ผู้ใช้งาน')}</strong><small>${escapeHtml(roleLabel(access))} · Final v${VERSION}</small></span>
          </div>
          <button class="tkn-app-launcher-close" type="button" aria-label="ปิดเมนู"><span class="tkn-shell-icon">${ICONS.close}</span></button>
        </div>
        <div class="tkn-app-launcher-content"></div>
        <div class="tkn-app-launcher-footer">
          <button class="tkn-install-entry" type="button" hidden><span class="tkn-shell-icon">${ICONS.install}</span><span>ติดตั้งเป็นแอป</span></button>
          <button class="tkn-logout-btn" type="button"><span class="tkn-shell-icon">${ICONS.logout}</span><span>ออกจากระบบ</span></button>
        </div>
      </section>`;
    const content = launcher.querySelector('.tkn-app-launcher-content');
    groupRoutes(routes).forEach((groupItems, groupName) => {
      const section = document.createElement('section');
      section.className = 'tkn-launcher-group';
      section.innerHTML = `<h2>${escapeHtml(groupName)}</h2><div class="tkn-app-launcher-grid"></div>`;
      const grid = section.querySelector('.tkn-app-launcher-grid');
      groupItems.forEach(route => grid.appendChild(routeLink(route)));
      content.appendChild(section);
    });

    const search=addMenuSearch(launcher.querySelector('.tkn-app-launcher-sheet'),content,'.tkn-launcher-group','tknLauncherMenuSearch');let previousFocus=null;
    const close = () => {
      launcher.classList.remove('is-open');
      launcher.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.remove('tkn-launcher-lock');
      document.querySelectorAll('[data-tkn-menu-button]').forEach(button=>button.setAttribute('aria-expanded','false'));if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
    };
    const open = (options={}) => {
      if(!launcher.classList.contains('is-open'))previousFocus=document.activeElement;
      launcher.classList.add('is-open');
      launcher.setAttribute('aria-hidden', 'false');
      document.documentElement.classList.add('tkn-launcher-lock');
      document.querySelectorAll('[data-tkn-menu-button]').forEach(button=>button.setAttribute('aria-expanded','true'));(options.focusSearch?search:launcher.querySelector('.tkn-app-launcher-close'))?.focus({preventScroll:true});
    };
    launcher.querySelector('.tkn-app-launcher-close').addEventListener('click', close);
    launcher.querySelector('.tkn-logout-btn').addEventListener('click', signOut);
    launcher.addEventListener('click', event => { if (event.target === launcher) close(); });
    launcher.querySelectorAll('a').forEach(link => link.addEventListener('click', close));
    matchMedia('(max-width:1024px)').addEventListener('change',event=>{if(!event.matches&&launcher.classList.contains('is-open'))close();});
    document.addEventListener('keydown', event => {
      if(!launcher.classList.contains('is-open'))return;
      if(event.key==='Escape'){event.preventDefault();close();}
      else if(event.key==='Tab'){const items=[...launcher.querySelectorAll('button,input,a[href]')].filter(node=>!node.disabled&&node.checkVisibility());const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
    });
    document.body.appendChild(launcher);
    return { launcher, open, close };
  }

  function renderMobileDock(routes, openLauncher) {
    const preferred = ['dashboard','pos','scan','promotions'];
    const pinned = preferred.map(key => routes.find(route => route.key === key)).filter(Boolean).slice(0, 4);
    if (!pinned.length) pinned.push(...routes.slice(0, 4));
    const dock = document.createElement('nav');
    dock.className = 'tkn-mobile-dock no-print';
    dock.style.setProperty('--tkn-dock-items', String(pinned.length + 1));
    dock.setAttribute('aria-label', 'เมนูด่วนมือถือ');
    pinned.forEach(route => dock.appendChild(routeLink(route, { compact:true })));
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'tkn-shell-dock-item';
    more.dataset.tknMenuButton='';more.setAttribute('aria-haspopup','dialog');more.setAttribute('aria-expanded','false');
    more.innerHTML = `<span class="tkn-shell-icon">${ICONS.more}</span><span>เมนู</span>`;
    more.addEventListener('click', openLauncher);
    dock.appendChild(more);
    document.body.appendChild(dock);
  }

  function wrapTables() {
    document.querySelectorAll('table').forEach(table => {
      if (table.closest('.tkn-table-scroll') || table.closest('[data-no-mobile-wrap]')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'tkn-table-scroll';
      wrapper.setAttribute('role', 'region');
      wrapper.setAttribute('aria-label', 'ตารางข้อมูล เลื่อนได้ในแนวนอน');
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    });
  }

  function improveDialogs() {
    document.querySelectorAll('dialog,[role="dialog"],.modal,.popup').forEach(dialog => {
      if (!dialog.hasAttribute('aria-label') && !dialog.hasAttribute('aria-labelledby')) {
        const heading = dialog.querySelector('h1,h2,h3,.modal-title,.dialog-title');
        if (heading?.textContent?.trim()) dialog.setAttribute('aria-label', heading.textContent.trim());
      }
    });
  }

  function createNetworkStatus() {
    const status = document.createElement('div');
    status.className = 'tkn-network-status no-print';
    status.setAttribute('role', 'status');
    status.textContent = currentPage==='event-pos.html'?'ออฟไลน์ · ขาย Event ที่เตรียมไว้ได้ บิลจะส่งเมื่อเชื่อมต่อ':'ออฟไลน์ — งานที่ต้องบันทึกข้อมูลจะใช้งานไม่ได้ชั่วคราว';
    document.body.appendChild(status);
    const update = () => {
      status.classList.toggle('is-offline', !navigator.onLine);
      if (navigator.onLine && status.dataset.wasOffline === 'true') toast('กลับมาออนไลน์แล้ว');
      status.dataset.wasOffline = String(!navigator.onLine);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  function platformInstallHelp() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    if (isIOS) return 'บน iPhone/iPad ให้เปิดด้วย Safari → ปุ่ม Share → “Add to Home Screen / เพิ่มไปยังหน้าจอโฮม”';
    if (isAndroid) return 'บน Android ให้เปิดเมนู Chrome (⋮) → “Install app / ติดตั้งแอป” หรือ “Add to Home screen”';
    return 'บนคอมพิวเตอร์ให้เปิดเมนู Chrome/Edge → “Install app / ติดตั้งแอป” หากปุ่มยังไม่พร้อม ให้ใช้งานหน้าเว็บอย่างน้อย 30 วินาทีแล้วลองอีกครั้ง';
  }

  function setupInstallPrompt(launcher) {
    if (isStandalone()) return;
    const button = launcher.querySelector('.tkn-install-entry');
    button.hidden = false;

    const closeInstallDialog = () => {
      document.querySelector('.tkn-app-install')?.remove();
    };

    const updateInstallButton = () => {
      if (!button) return;
      if (isStandalone() || PWA_INSTALL.installed) {
        button.hidden = true;
        return;
      }
      button.hidden = false;
      const label = button.querySelector('span:last-child');
      if (label) label.textContent = PWA_INSTALL.deferredPrompt ? 'ติดตั้งเป็นแอป' : 'ติดตั้งเป็นแอป';
    };

    const openInstallDialog = () => {
      closeInstallDialog();
      const canPrompt = Boolean(PWA_INSTALL.deferredPrompt);
      const overlay = document.createElement('div');
      overlay.className = 'tkn-app-install no-print';
      overlay.innerHTML = `
        <section class="tkn-app-install-card" role="dialog" aria-modal="true" aria-label="ติดตั้งแอป">
          <button class="tkn-app-install-close" type="button" aria-label="ปิด">×</button>
          <div class="tkn-app-install-logo"><img src="./assets/icons/tkn-premium-192-3e765f919a4d.png?v=${VERSION}" width="192" height="192" alt="TKN POS ERP"></div>
          <span class="tkn-app-install-kicker">INSTALL APP</span>
          <h2>${escapeHtml(BRANDING.app_name || COMPANY)}</h2>
          <p>${escapeHtml(BRANDING.install_message || 'ติดตั้งระบบไว้บนหน้าจอหลักเพื่อเปิดใช้งานได้รวดเร็วขึ้น')}</p>
          <div class="tkn-app-install-features">
            <span>เปิดเร็วจากหน้าจอหลัก</span><span>รองรับคอมพิวเตอร์ มือถือ และแท็บเล็ต</span><span>ใช้หน้าจอแบบแอป</span>
          </div>
          ${canPrompt ? '' : `<p class="tkn-app-install-help">${escapeHtml(platformInstallHelp())}</p>`}
          <div class="tkn-app-install-actions">
            <button class="tkn-app-install-cancel" type="button">ไว้ภายหลัง</button>
            <button class="tkn-app-install-confirm" type="button">${canPrompt ? 'ติดตั้งแอป' : 'ตรวจสอบอีกครั้ง'}</button>
          </div>
        </section>`;
      overlay.querySelector('.tkn-app-install-close').addEventListener('click', closeInstallDialog);
      overlay.querySelector('.tkn-app-install-cancel').addEventListener('click', closeInstallDialog);
      overlay.addEventListener('click', event => { if (event.target === overlay) closeInstallDialog(); });
      overlay.querySelector('.tkn-app-install-confirm').addEventListener('click', async () => {
        const promptEvent = PWA_INSTALL.deferredPrompt;
        if (!promptEvent) {
          toast(platformInstallHelp(), 6000);
          closeInstallDialog();
          return;
        }
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice.catch(() => null);
          if (choice?.outcome === 'accepted') button.hidden = true;
        } finally {
          PWA_INSTALL.deferredPrompt = null;
          dispatchPwaState('prompt-consumed');
          closeInstallDialog();
        }
      });
      document.body.appendChild(overlay);
      overlay.querySelector('.tkn-app-install-confirm')?.focus();
    };

    button.addEventListener('click', openInstallDialog);
    window.addEventListener('tkn:pwa-state', updateInstallButton);
    window.addEventListener('appinstalled', () => {
      button.hidden = true;
      closeInstallDialog();
      toast(`ติดตั้ง ${BRANDING.app_short_name || COMPANY} แล้ว`);
    });
    updateInstallButton();
  }

  function loadThaiCategoryLabels() {
    if (document.querySelector('script[data-tkn-category-th="5.27.1"]')) return;
    const script = document.createElement('script');
    script.src = './js/tkn-category-th-v5-27-1.js?v=5.27.1';
    script.defer = true;
    script.dataset.tknCategoryTh = '5.27.1';
    document.head.appendChild(script);
  }


  function loadUnifiedScanner() {
    if (['stock-promotions.html','print-labels.html'].includes(currentPage)) return;
    if (!document.querySelector('link[data-tkn-unified-scanner],link[href*="tkn-unified-scanner-v5-29-0.css"]')) {
      const link=document.createElement('link');
      link.rel='stylesheet'; link.href='./css/tkn-unified-scanner-v5-29-0.css?v=5.29.0';
      link.dataset.tknUnifiedScanner='5.29.0'; document.head.appendChild(link);
    }
    if (!document.querySelector('script[data-tkn-unified-scanner],script[src*="tkn-unified-scanner-v5-29-0.js"]')) {
      const script=document.createElement('script');
      script.src='./js/tkn-unified-scanner-v5-29-0.js?v=5.29.0'; script.defer=true;
      script.dataset.tknUnifiedScanner='5.29.0'; document.head.appendChild(script);
    }
  }

  let serviceWorkerRegistrationPromise = null;
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return Promise.resolve(null);
    if (serviceWorkerRegistrationPromise) return serviceWorkerRegistrationPromise;
    serviceWorkerRegistrationPromise = navigator.serviceWorker
      .register('./service-worker-v5.31.28.js', { scope:'./', updateViaCache:'none' })
      .then(async registration => {
        try { await navigator.serviceWorker.ready; } catch {}
        PWA_INSTALL.serviceWorkerReady = true;
        PWA_INSTALL.serviceWorkerError = null;
        dispatchPwaState('service-worker-ready');
        return registration;
      })
      .catch(error => {
        PWA_INSTALL.serviceWorkerError = error;
        dispatchPwaState('service-worker-error');
        console.warn('Service worker registration failed:', error);
        return null;
      });
    return serviceWorkerRegistrationPromise;
  }

  function observeDynamicContent() {
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        wrapTables();
        improveDialogs();
      });
    });
    observer.observe(document.body, { childList:true, subtree:true });
  }

  function removeLegacyShell() {
    document.querySelectorAll('.tkn-nav-bar[data-tkn-dynamic-nav],.tkn-mobile-topbar,.tkn-mobile-dock,.tkn-app-launcher,.tkn-app-install').forEach(node => node.remove());
    document.body.classList.remove('tkn-has-sidebar');
  }

  function firstAllowedRoute(access) {
    return allowedRoutes(access)[0] || null;
  }

  function enforceCurrentRoute(access) {
    if((access?.event_only||access?.role==='event_cashier')&&!['event-pos.html','set-password.html'].includes(currentPage)){location.replace('./event-pos.html?choose=1');return false;}
    const route = routeForPage();
    if (!route || canRoute(access, route)) return true;
    const fallback = firstAllowedRoute(access);
    alert(`บัญชีนี้ไม่มีสิทธิ์ใช้งานฟังก์ชัน “${route.label}”`);
    location.replace(access.landing_page || fallback?.href || './index.html');
    return false;
  }

  let mounted=false,launcherApi=null,navigationAccess=null,navigationSignature='',eventScopeOnly=null,eventDockObserver=null;

  function measureEventDock(){
    if(currentPage!=='event-pos.html')return;
    const bounds=document.querySelector('.tkn-mobile-dock')?.getBoundingClientRect();
    if(bounds?.height>0)document.documentElement.style.setProperty('--tkn-event-dock-offset',Math.ceil(innerHeight-bounds.top+8)+'px');
  }
  window.addEventListener('resize',measureEventDock,{passive:true});

  function renderNavigation(rawAccess){
    const source=normalizeAccess(rawAccess);if(!source?.user_id)return;
    const access=currentPage==='event-pos.html'&&eventScopeOnly===true?{...source,event_only:true}:source;
    const signature=JSON.stringify([access.user_id,access.full_name,access.email,access.role,access.event_only,[...access.permissions].sort()]);
    navigationAccess=source;if(signature===navigationSignature)return;navigationSignature=signature;
    const open=document.querySelector('.tkn-app-launcher')?.classList.contains('is-open');
    const searches=['tknDesktopMenuSearch','tknLauncherMenuSearch'].map(id=>[id,document.getElementById(id)?.value||'']);
    document.querySelectorAll('.tkn-desktop-sidebar,.tkn-mobile-dock,.tkn-app-launcher').forEach(node=>node.remove());
    const routes=allowedRoutes(access);renderDesktopSidebar(access,routes);renderQuickActions(routes);
    launcherApi=renderLauncher(access,routes);renderMobileDock(routes,launcherApi.open);setupInstallPrompt(launcherApi.launcher);
    if(currentPage==='event-pos.html'){eventDockObserver?.disconnect();measureEventDock();if(typeof ResizeObserver==='function'){eventDockObserver=new ResizeObserver(measureEventDock);eventDockObserver.observe(document.querySelector('.tkn-mobile-dock'));}}
    for(const [id,value]of searches){const input=document.getElementById(id);if(input&&value){input.value=value;input.dispatchEvent(new Event('input'));}}
    if(open)launcherApi.open();
  }

  function setEventOnly(value){
    if(currentPage!=='event-pos.html')return;eventScopeOnly=value===true;
    if(mounted&&navigationAccess)renderNavigation(navigationAccess);
  }

  async function refreshEventNavigation(){
    try{const client=await ensureSupabaseClient();if(!client)return;const session=await getSession(client);if(!session)return;const access=await fetchAccess(client,session);if(access&&mounted)renderNavigation(access);}catch(error){console.warn('Event navigation refresh unavailable:',error);}
  }
  window.addEventListener('online',()=>{if(currentPage==='event-pos.html'&&mounted)void refreshEventNavigation();});

  function mountShell(access) {
    if (mounted || !access?.user_id) return;
    if (!enforceCurrentRoute(access)) return;
    mounted = true;
    removeLegacyShell();
    window.TKNShellLayout?.reserve(true);
    document.body.classList.add('tkn-unified-shell', 'tkn-shell-ready');
    if (isStandalone()) document.body.classList.add('tkn-app-standalone');
    if (isHome()) document.body.classList.add('tkn-home-page');

    renderMobileTopbar();
    renderNavigation(access);
    const menuButton=document.querySelector('.tkn-mobile-menu');if(menuButton)menuButton.onclick=()=>launcherApi?.open();
    document.addEventListener('keydown',event=>{if(!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=='k')return;if(document.querySelector('dialog[open],.shift-lock-screen:not([hidden]),.modal:not(.hidden)'))return;event.preventDefault();if(matchMedia('(max-width:1024px)').matches)launcherApi.open({focusSearch:true});else document.getElementById('tknDesktopMenuSearch')?.focus({preventScroll:true});});
    createNetworkStatus();
    wrapTables();
    improveDialogs();
    observeDynamicContent();
    loadThaiCategoryLabels();
    registerServiceWorker();
    document.body.classList.remove('tkn-shell-loading');
  }

  async function start() {
    loadUnifiedScanner();
    void loadBranding().then(applyShellBranding);
    document.body.classList.add('tkn-shell-loading');
    if (SKIP_SHELL.has(currentPage)) {
      if (PRINT_PAGES.has(currentPage)) document.body.classList.add('tkn-print-page');
      document.body.classList.remove('tkn-shell-loading');
      loadThaiCategoryLabels();
      registerServiceWorker();
      return;
    }

    removeLegacyShell();
    const access = await resolveAccess();
    if (access?.user_id) {
      mountShell(access);
      if(currentPage==='event-pos.html'&&refreshEventAccessNeeded)void refreshEventNavigation();
      return;
    }

    document.body.classList.remove('tkn-shell-loading');
    if (!isHome()&&currentPage!=='event-pos.html') {
      location.replace('./index.html');
      return;
    }

    window.TKNShellLayout?.release();

    const lateMount = event => mountShell(normalizeAccess(event.detail));
    window.addEventListener('tkn:access-ready', lateMount, { once:true });
    window.addEventListener('tkn-security-ready', lateMount, { once:true });
  }

  // Register PWA worker immediately; do not wait for branding/auth or window.load.
  registerServiceWorker();

  window.TKNPWAInstall = Object.freeze({
    version: VERSION,
    status: () => ({
      installable: Boolean(PWA_INSTALL.deferredPrompt),
      installed: isStandalone() || PWA_INSTALL.installed,
      serviceWorkerReady: PWA_INSTALL.serviceWorkerReady,
      serviceWorkerError: PWA_INSTALL.serviceWorkerError ? String(PWA_INSTALL.serviceWorkerError.message || PWA_INSTALL.serviceWorkerError) : '',
      promptSeenAt: PWA_INSTALL.promptSeenAt
    })
  });

  window.TKNAppNavigation = Object.freeze({ version:VERSION, routes:ROUTES, icons:ICONS, can, canRoute, routeForPage });
  window.TKNAppShell = Object.freeze({ version:VERSION, toast, safeBack, signOut, setEventOnly, branding:() => ({ ...BRANDING }) });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once:true });
  else start();
})();

(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const html = (node, markup, scope, options = {}) => window.TKNLiveUI ? TKNLiveUI.html(node, markup, { scope, ...options }) : (node.innerHTML = markup);
  const message = (node, text, type = '') => { node.textContent = text; node.className = 'msg ' + type; node.setAttribute('role', type === 'error' ? 'alert' : 'status'); };
  const number = value => Number(value || 0).toLocaleString('th-TH', { maximumFractionDigits: 3 });
  const error = value => /STOCK_CHANGED/.test(value?.message || '') ? 'ยอดคงเหลือหรือขั้นต่ำเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนปรับใหม่' : value?.message || 'ทำรายการไม่สำเร็จ';
  function watch(tables, reload) {
    let timer, running = false, trailing = false;
    const refresh = async () => {
      if (document.hidden || !navigator.onLine) return;
      if (running) { trailing = true; return; }
      running = true;
      try { do { trailing = false; await reload(); } while (trailing); }
      catch (_) {} finally { running = false; }
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 120); };
    const channel = window.supabaseClient.channel('inventory-workbench:' + location.pathname);
    tables.forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule));
    channel.subscribe();
    const fallback = setInterval(refresh, 30000);
    window.addEventListener('online', schedule); document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pagehide', () => { clearInterval(fallback); clearTimeout(timer); window.supabaseClient.removeChannel(channel); }, { once: true });
  }
  function pager(prefix, page, total, size, busy) {
    const pages = Math.max(1, Math.ceil(total / size));
    document.getElementById(prefix + 'Page').textContent = 'หน้า ' + page + '/' + pages + ' · ' + number(total) + ' รายการ';
    document.getElementById(prefix + 'Prev').disabled = busy || page <= 1;
    document.getElementById(prefix + 'Next').disabled = busy || page >= pages;
  }
  window.TKNInventoryWorkbench = Object.freeze({ esc, html, message, number, error, watch, pager });
})();

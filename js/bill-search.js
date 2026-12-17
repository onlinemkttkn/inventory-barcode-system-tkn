import { supabaseClient } from './supabase-client.js';
import {
  loadAccessContext,
  guardPage,
  hasPermission,
  applyPermissionElements
} from './access-control.js';

const state = {
  role: sessionStorage.getItem('tkn_user_role') || 'staff',
  bills: [],
  selectedBill: null, searchEpoch: 0, detailEpoch: 0, detailReady: false, permissions: new Set()
};

const els = {
  keyword: document.querySelector('#keyword'),
  dateFrom: document.querySelector('#dateFrom'),
  dateTo: document.querySelector('#dateTo'),
  paymentChannel: document.querySelector('#paymentChannel'),
  salesChannel: document.querySelector('#salesChannel'),
  status: document.querySelector('#status'),
  searchButton: document.querySelector('#searchButton'),
  resetButton: document.querySelector('#resetButton'),
  billRows: document.querySelector('#billRows'),
  resultMessage: document.querySelector('#resultMessage'),
  summaryBills: document.querySelector('#summaryBills'),
  summaryTotal: document.querySelector('#summaryTotal'),
  summaryReturns: document.querySelector('#summaryReturns'),
  billDialog: document.querySelector('#billDialog'),
  dialogBillNo: document.querySelector('#dialogBillNo'),
  dialogContent: document.querySelector('#dialogContent'),
  closeDialog: document.querySelector('#closeDialog'),
  reprintButton: document.querySelector('#reprintButton'),
  returnButton: document.querySelector('#returnButton'),
  voidButton: document.querySelector('#voidButton')
};

function formatMoney(value) {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB'
  }).format(Number(value || 0));
}

function formatDate(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function channelLabel(value) {
  const labels = {
    STORE: 'หน้าร้าน',
    ONLINE: 'ออนไลน์',
    LINE: 'LINE OA',
    FACEBOOK: 'Facebook',
    WEBSITE: 'Website',
    MARKETPLACE: 'Marketplace',
    CASH: 'เงินสด',
    QR: 'QR',
    TRANSFER: 'โอน',
    CARD: 'บัตร',
    CREDIT_CARD: 'บัตรเครดิต',
    DEBIT_CARD: 'บัตรเดบิต'
  };

  return labels[String(value || '').toUpperCase()] || value || '-';
}

function statusLabel(value) {
  const labels = {
    COMPLETED: 'สำเร็จ',
    VOIDED: 'ยกเลิก',
    CANCELLED: 'ยกเลิก',
    RETURNED: 'คืนสินค้า',
    PARTIAL_RETURN: 'คืนบางส่วน',
    DRAFT: 'แบบร่าง'
  };

  return labels[String(value || '').toUpperCase()] || value || '-';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function buildRpcParams() {
  return {
    p_keyword: els.keyword.value.trim() || null,
    p_date_from: els.dateFrom.value || null,
    p_date_to: els.dateTo.value || null,
    p_payment_method: els.paymentChannel.value || null,
    p_sales_channel: els.salesChannel.value || null,
    p_status: els.status.value || null,
    p_limit: 200
  };
}

async function searchBills() {
  const epoch=++state.searchEpoch;
  if(els.dateFrom.value&&els.dateTo.value&&els.dateFrom.value>els.dateTo.value){state.bills=[];render();els.searchButton.disabled=false;els.resultMessage.textContent="วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด";return;}
  els.searchButton.disabled = true;
  els.resultMessage.textContent = 'กำลังโหลดข้อมูล...';

  try {
    const { data, error } = await supabaseClient.rpc(
      'search_sales_bills_phase_9_2',
      buildRpcParams()
    );

    if (error) throw error;

    if(epoch!==state.searchEpoch)return;
    state.bills = Array.isArray(data) ? data : [];
    render();
  } catch (error) {
    if(epoch!==state.searchEpoch)return;
    console.error(error);
    state.bills = [];
    render();
    els.resultMessage.textContent = `โหลดข้อมูลไม่สำเร็จ: ${error.message}`;
  } finally {
    if(epoch===state.searchEpoch)els.searchButton.disabled = false;
  }
}

function render() {
  els.billRows.innerHTML = '';

  if (!state.bills.length) {
    els.billRows.innerHTML =
      '<tr><td class="empty-row" colspan="8">ไม่พบข้อมูลตามเงื่อนไข</td></tr>';
  } else {
    for (const bill of state.bills) {
      const row = document.createElement('tr');

      row.innerHTML = `
        <td><strong>${escapeHtml(bill.sale_no)}</strong></td>
        <td>${formatDate(bill.created_at)}</td>
        <td>${escapeHtml(bill.customer_name || 'Walk-in')}</td>
        <td>${channelLabel(bill.sales_channel)}</td>
        <td>${channelLabel(bill.payment_method)}</td>
        <td>${formatMoney(bill.net_total)}</td>
        <td>
          <span class="status ${String(bill.status || '').toLowerCase()}">
            ${statusLabel(bill.status)}
          </span>
        </td>
        <td>
          <button class="secondary-button view-bill"
            type="button" data-id="${escapeHtml(bill.id)}">
            ดูรายละเอียด
          </button>
        </td>
      `;

      els.billRows.append(row);
    }
  }

  const total = state.bills.reduce(
    (sum, bill) => sum + Number(bill.net_total || 0), 0
  );

  const returns = state.bills.filter((bill) =>
    ['RETURNED', 'PARTIAL_RETURN'].includes(
      String(bill.status || '').toUpperCase()
    )
  ).length;

  els.summaryBills.textContent = String(state.bills.length);
  els.summaryTotal.textContent = formatMoney(total);
  els.summaryReturns.textContent = String(returns);
  els.resultMessage.textContent = `แสดง ${state.bills.length} บิลล่าสุด (สูงสุด 200) · ยอดสรุปเฉพาะบิลที่แสดง`;

  document.querySelectorAll('.view-bill').forEach((button) => {
    button.addEventListener('click', () => openBill(button.dataset.id));
  });
}

async function openBill(id) {
  const epoch=++state.detailEpoch;state.detailReady=false;
  [els.reprintButton,els.returnButton,els.voidButton].forEach(button=>button.disabled=true);
  const bill = state.bills.find((item) => String(item.id) === String(id));
  if (!bill) return;

  state.selectedBill = bill;
  els.dialogBillNo.textContent = bill.sale_no || '-';
  els.dialogContent.innerHTML = '<p>กำลังโหลดรายละเอียด...</p>';
  if(!els.billDialog.open)els.billDialog.showModal();

  try {
    const { data: items, error } = await supabaseClient.rpc(
      'get_sale_items_phase_9_2',
      { p_sale_id: id }
    );

    if (error) throw error;

    if(epoch!==state.detailEpoch||!els.billDialog.open)return;
    const billItems = items || [];
    const itemDiscount = (item) => {
      const stored = Number(item.discount_amount || 0);
      if (Number.isFinite(stored) && stored >= 0) return stored;
      return Math.max((Number(item.quantity || 0) * Number(item.unit_price || 0)) - Number(item.line_total || 0), 0);
    };
    const itemDiscountTotal = billItems.reduce((sum, item) => sum + itemDiscount(item), 0);
    const billLevelDiscount = Math.max(Number(bill.discount_amount || 0), 0);
    const totalDiscount = itemDiscountTotal + billLevelDiscount;
    const grossSubtotal = billItems.reduce(
      (sum, item) => sum + (Number(item.quantity || 0) * Number(item.unit_price || 0)),
      0
    );

    els.dialogContent.innerHTML = `
      <div class="bill-meta">
        <p><strong>วันที่:</strong><br>${formatDate(bill.created_at)}</p>
        <p><strong>ลูกค้า:</strong><br>${escapeHtml(bill.customer_name || 'Walk-in')}</p>
        <p><strong>เบอร์โทร:</strong><br>${escapeHtml(bill.customer_phone || '-')}</p>
        <p><strong>ชำระเงิน:</strong><br>${channelLabel(bill.payment_method)}</p>
      </div>

      <ul class="item-list">
        ${billItems.map((item) => {
          const discount = itemDiscount(item);
          return `
          <li class="${discount > 0 ? 'bill-item-discounted' : ''}">
            <span>
              ${escapeHtml(item.product_name_snapshot || '-')}
              <br>
              <small>
                ${escapeHtml(item.product_code_snapshot || '-')}
                ·
                ${escapeHtml(item.barcode_snapshot || '-')}
              </small>
              ${discount > 0 ? `<small class="bill-item-discount-label">ส่วนลด -${formatMoney(discount)}</small>` : ''}
            </span>

            <strong class="bill-item-price">
              <span>${Number(item.quantity || 0)} × ${formatMoney(item.unit_price)}</span>
              <span>สุทธิ ${formatMoney(item.line_total)}</span>
            </strong>
          </li>`;
        }).join('')}
      </ul>

      <div class="bill-total-summary">
        <p><span>ยอดก่อนส่วนลด</span><strong>${formatMoney(grossSubtotal)}</strong></p>
        <p class="bill-discount-row"><span>ส่วนลด</span><strong>-${formatMoney(totalDiscount)}</strong></p>
        <p class="bill-net-row"><span>ยอดสุทธิ</span><strong>${formatMoney(bill.net_total)}</strong></p>
      </div>
    `;

    applyPermissionElements(
      {
        role: state.role,
        permissions: Array.from(state.permissions)
      },
      els.billDialog
    );

    const status = String(bill.status || '').toUpperCase();
    const isVoided = ['VOIDED', 'CANCELLED'].includes(status);

    const granted=state.permissions;
    els.voidButton.disabled = isVoided||!granted.has('pos.void_bill');
    els.voidButton.hidden = isVoided||!granted.has('pos.void_bill');
    els.returnButton.disabled = isVoided||!granted.has('pos.return_create');
    state.detailReady=true;
  } catch (error) {
    if(epoch!==state.detailEpoch||!els.billDialog.open)return;
    console.error(error);
    els.dialogContent.innerHTML =
      `<p>โหลดรายละเอียดไม่สำเร็จ: ${escapeHtml(error.message)}</p>`;
  }
}

els.searchButton.addEventListener('click', searchBills);

els.resetButton.addEventListener('click', () => {
  [
    els.keyword,
    els.dateFrom,
    els.dateTo,
    els.paymentChannel,
    els.salesChannel,
    els.status
  ].forEach((element) => {
    element.value = '';
  });

  searchBills();
});

els.keyword.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') searchBills();
});

els.billDialog.addEventListener('close',()=>{state.detailEpoch++;state.detailReady=false;});
els.closeDialog.addEventListener('click', () => {
  els.billDialog.close();
});

els.reprintButton.addEventListener('click', () => {
  if (!state.selectedBill || !state.detailReady) return;

  const url =
    `./phase-9-2-reprint-receipt.html?sale_id=`
    + encodeURIComponent(state.selectedBill.id)
    + `&sale_no=`
    + encodeURIComponent(state.selectedBill.sale_no || '');

  window.open(url, '_blank', 'width=520,height=760,noopener,noreferrer');
});

els.returnButton.addEventListener('click', () => {
  if (!state.selectedBill || !state.detailReady) return;

  window.location.href =
    `./sales-return.html?sale_id=`
    + encodeURIComponent(state.selectedBill.id)
    + `&sale_no=`
    + encodeURIComponent(state.selectedBill.sale_no || '');
});

els.voidButton.addEventListener('click', () => {
  if (!state.selectedBill || !state.detailReady) return;

  const url =
    `./phase-9-2-void-bill.html?sale_id=`
    + encodeURIComponent(state.selectedBill.id)
    + `&sale_no=`
    + encodeURIComponent(state.selectedBill.sale_no || '');

  const popup = window.open(
    url,
    'tknVoidBillPopup',
    'popup=yes,width=620,height=640,resizable=yes,scrollbars=yes'
  );

  if (!popup) {
    window.location.href = url;
  } else {
    popup.focus();
  }
});

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;

  if (event.data?.type === 'TKN_BILL_VOIDED') {
    els.billDialog.close();
    searchBills();
  }
});

window.addEventListener('focus', () => {
  if (sessionStorage.getItem('tkn_bill_search_refresh') === '1') {
    sessionStorage.removeItem('tkn_bill_search_refresh');
    searchBills();
  }
});

async function initializeBillSearch() {
  try {
    const access = await loadAccessContext(supabaseClient);

    if (!guardPage(access, 'pos.search_bill')) return;

    state.role = access.role;
    state.permissions=new Set(access.permissions||[]);

    const canVoid = hasPermission(access, 'pos.void_bill');
    els.voidButton.hidden = !canVoid;
    els.voidButton.disabled = !canVoid;

    await searchBills();
  } catch (error) {
    console.error('Bill search initialization error:', error);
    els.resultMessage.textContent =
      `เริ่มต้นหน้าค้นหาบิลไม่สำเร็จ: ${error.message}`;
  }
}

initializeBillSearch();

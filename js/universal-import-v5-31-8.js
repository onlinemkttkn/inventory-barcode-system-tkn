(() => {
  'use strict';
  const F = window.TKNReceivingFile;
  const ids = ['fileInput','dropZone','templateBadge','branchSelect','batchName','sourceName','markupPercent','vatRate','roundPrice','lineCount','qtyCount','trackingCount','skuCount','problemCount','validationSummary','previewBody','message','analyzeBtn','createBatchBtn','sheetTools','sheetSelect','sheetSummary','costMode','costRatio','costRatioField','excludeIncomplete','confirmDuplicates','duplicateConfirmField','previewFilter','previewSummary','exportReviewBtn'];
  const E = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
  const state = { file: null, analysis: null, rows: [], template: 'UNIVERSAL', source: 'UNIVERSAL', fingerprint: '', branches: [], busy: false, worker: null };
  const norm = value => String(value ?? '').trim();
  const num = (value, fallback = 0) => { const parsed = F.number(value); return parsed != null && Number.isFinite(parsed) ? parsed : fallback; };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money = value => new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value || 0));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const labels = { INVALID_QTY: 'จำนวนไม่ครบ/ไม่ถูกต้อง', NO_NAME: 'ไม่มีชื่อสินค้า', FORMULA_ERROR: 'สูตร Excel ผิด', WAITING_COST: 'รอต้นทุนจริง', WAITING_CATEGORY: 'รอยืนยันหมวด', COST_MISMATCH: 'ราคารวมไม่ตรง', COST_AMBIGUOUS: 'ราคาไม่ถูกต้อง', AMBIGUOUS_SKU: 'SKU ตรงหลายตัว — เลือกตอนตรวจรับ', NO_SKU_MATCH: 'ยังไม่พบ SKU — จับคู่ตอนตรวจรับ', DUPLICATE_LINE: 'แถวซ้ำ — ต้องตรวจ' };
  const incomplete = row => row.validation_flags.some(flag => ['INVALID_QTY','NO_NAME','FORMULA_ERROR'].includes(flag));
  function msg(message, type = '') { E.message.textContent = message || ''; E.message.className = 'ui-message ' + type; }
  async function client() { for (let i = 0; i < 60; i++) { if (window.supabaseClient) return window.supabaseClient; await sleep(100); } return null; }
  function lockInputs(locked) { for (const id of ['fileInput','sheetSelect','costMode','costRatio','markupPercent','vatRate','roundPrice','excludeIncomplete','confirmDuplicates','branchSelect','batchName','sourceName','analyzeBtn']) E[id].disabled = locked; }
  function sellingPrice(cost) {
    if (!(cost > 0)) return 0;
    let price = cost * (1 + num(E.vatRate.value, 7) / 100) + cost * num(E.markupPercent.value, 30) / 100;
    if (E.roundPrice.checked && Math.abs(price - Math.round(price)) > .000001) price = Math.ceil((price - .0000001) / 10) * 10;
    return Number(price.toFixed(2));
  }
  function canonical(record) {
    const v = record.fields, flags = [];
    const formulaError = value => /^#(N\/A|REF!|NAME\?|VALUE!|DIV\/0!|NUM!|SPILL!|CALC!)$/i.test(norm(value));
    const clean = value => formulaError(value) ? '' : norm(value);
    const qty = num(v.qty), unit = num(v.unitCost), total = num(v.totalCost);
    const sourceCost = unit > 0 ? unit : total > 0 && qty > 0 ? total / qty : 0;
    const mode = E.costMode.value;
    const calculated = mode === 'reference' ? 0 : sourceCost * (mode === 'ratio' ? num(E.costRatio.value) / 100 : 1);
    const sourceName = clean(v.name) || 'สินค้าไม่ระบุชื่อ';
    const category = window.TKNCategoryEngine.classify({ name: sourceName, mainCategory: v.category, subCategory: v.subCategory, sourceSku: v.sku });
    const main = category.category || 'ยังไม่จัดประเภท';
    const sub = clean(v.subCategory) || 'ทั่วไป';
    const thaiName = window.TKNThaiProductName?.make({ originalName: sourceName, mainCategory: main, subCategory: sub, sku: v.sku || v.barcode }) || { name: sourceName, status: 'SOURCE_FALLBACK' };
    if (!clean(v.name)) flags.push('NO_NAME');
    if (!(qty > 0) || !Number.isInteger(qty)) flags.push('INVALID_QTY');
    if (Object.values(v).some(formulaError)) flags.push('FORMULA_ERROR');
    if (!(calculated > 0)) flags.push('WAITING_COST');
    if (unit > 0 && total > 0 && qty > 0 && Math.abs(unit * qty - total) > .02) flags.push('COST_MISMATCH');
    if ([v.unitCost, v.totalCost].some(value => norm(value) && (!Number.isFinite(F.number(value)) || F.number(value) < 0))) flags.push('COST_AMBIGUOUS');
    if (!category.autoConfirm) flags.push('WAITING_CATEGORY');
    return { source_sheet: record.sheet, line_no: record.line, source_batch: clean(v.batch), tracking_number: clean(v.tracking), order_number: clean(v.order), source_sku: clean(v.sku), barcode: clean(v.barcode), expected_quantity: Math.max(0, qty), source_unit_cost: unit || null, source_total_cost: total || null, unit_cost: calculated || null, selling_price: sellingPrice(calculated) || null, source_box: clean(v.box), product_name: thaiName.name, source_product_name: sourceName, product_name_th_status: thaiName.status, source_category: clean(v.category), source_subcategory: clean(v.subCategory), source_status: clean(v.status), source_shop: clean(v.shop), source_business: clean(v.business), category_th: main, subcategory_th: sub, category_status: category.autoConfirm ? 'AUTO' : 'REVIEW', validation_flags: [...new Set(flags)], diagnostics: record.diagnostics, raw_data: { row: record.raw, _tkn_source_product_name: sourceName, _tkn_thai_product_name: thaiName.name, _tkn_product_name_th_status: thaiName.status, _tkn_file_review: record.diagnostics, _tkn_tracking_aliases: [...new Set([v.tracking, v.tracking2].map(F.matchKey).filter(Boolean))], _tkn_cost_mode: mode, _tkn_cost_ratio: mode === 'ratio' ? num(E.costRatio.value) : null } };
  }
  function csvRows(text) { const out = []; let row = [], cell = '', quoted = false; for (let i = 0; i < text.length; i++) { const c = text[i], next = text[i + 1]; if (c === '"') { if (quoted && next === '"') { cell += '"'; i++; } else quoted = !quoted; } else if (c === ',' && !quoted) { row.push(cell); cell = ''; } else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && next === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; } if (cell || row.length) { row.push(cell); out.push(row); } return out; }
  async function readFile(file) {
    if (/\.csv$/i.test(file.name)) return [{ name: 'CSV', rows: csvRows((await file.text()).replace(/^\uFEFF/, '')) }];
    const data = await file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const worker = new Worker('./js/tkn-workbook-worker.js?v=' + (window.TKN_APP_VERSION || '5.42.0'));
      state.worker = worker;
      const finish = () => { worker.terminate(); state.worker = null; };
      worker.onmessage = ({ data }) => { finish(); data.error ? reject(new Error(data.error)) : resolve(data.sheets); };
      worker.onerror = () => { finish(); reject(new Error('โหลดตัวอ่าน Excel ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่')); };
      worker.postMessage(data, [data]);
    });
  }
  async function hashText(value) { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join(''); }
  function importRows() { return E.excludeIncomplete.checked ? state.rows.filter(row => !incomplete(row)) : state.rows; }
  function canCreate() { return !!importRows().length && !importRows().some(incomplete) && (E.costMode.value !== 'ratio' || (num(E.costRatio.value) > 0 && num(E.costRatio.value) <= 1000)) && num(E.markupPercent.value, -1) >= 0 && num(E.markupPercent.value) <= 1000 && num(E.vatRate.value, -1) >= 0 && num(E.vatRate.value) <= 100 && (!state.rows.some(row => row.diagnostics.includes('DUPLICATE_LINE')) || E.confirmDuplicates.checked); }
  async function rebuild() {
    if (!state.analysis || state.busy) return;
    state.busy = true; lockInputs(true); E.createBatchBtn.disabled = true;
    try {
      const prepared = F.prepare(state.analysis, E.sheetSelect.value);
      state.rows = [];
      for (let index = 0; index < prepared.length; index++) {
        state.rows.push(canonical(prepared[index]));
        if (index % 200 === 199) await sleep(0);
      }
      state.fingerprint = await hashText(state.rows.map(row => [row.source_batch,row.tracking_number,row.order_number,row.source_sku,row.barcode,row.expected_quantity,row.source_unit_cost,row.source_total_cost,row.source_product_name,row.source_category,row.source_subcategory].map(norm).join('|')).sort().join('\n'));
      E.costRatioField.hidden = E.costMode.value !== 'ratio';
      E.templateBadge.textContent = state.template + ' · ' + E.sheetSelect.value;
      E.sheetSummary.textContent = 'ใช้เฉพาะชีต ' + E.sheetSelect.value + ' · ชีตอื่นใช้เทียบ SKU/หมวดเท่านั้น ไม่บวกจำนวนซ้ำ · เลขแถวอ้างอิงต้นฉบับ · ' + (E.costMode.value === 'reference' ? 'ราคาจากไฟล์ยังไม่ใช่ต้นทุนรับเข้าจริง' : 'ต้นทุนตามตัวเลือกด้านบน');
      render(); msg('ตรวจไฟล์แล้ว ยังไม่มีการนำเข้าหรือเปลี่ยนสต็อก', 'success');
    } catch (error) { state.rows = []; render(); msg(error.message, 'error'); }
    finally { state.busy = false; lockInputs(false); render(); }
  }
  async function analyze() {
    if (!state.file || state.busy) return;
    state.busy = true; state.rows = []; state.analysis = null; lockInputs(true); E.createBatchBtn.disabled = true; E.sheetTools.hidden = true; render(); msg('กำลังอ่านไฟล์และเทียบชีต…');
    try {
      state.analysis = F.inspect(await readFile(state.file));
      const options = state.analysis.sheets.filter(sheet => !sheet.helper && sheet.records.length);
      E.sheetSelect.innerHTML = options.map(sheet => '<option value="' + esc(sheet.name) + '">' + esc(sheet.name) + ' · ' + sheet.records.length.toLocaleString('th-TH') + ' แถว</option>').join('');
      E.sheetSelect.value = state.analysis.preferred;
      E.sheetTools.hidden = false; E.excludeIncomplete.checked = false; E.confirmDuplicates.checked = false;
      state.template = /j[&＆]?t/i.test(state.file.name) ? 'JT_WORKBOOK' : state.analysis.sheets.some(sheet => sheet.headerKeys.includes('sku')) ? 'SPX' : 'UNIVERSAL';
      const previousSource = state.source;
      state.source = state.template === 'JT_WORKBOOK' ? 'JT' : state.template;
      if (!E.sourceName.value || E.sourceName.value === previousSource) E.sourceName.value = state.source;
    } catch (error) { state.analysis = null; msg(error.message, 'error'); }
    finally { state.busy = false; lockInputs(false); }
    if (state.analysis) await rebuild();
  }
  function render() {
    const rows = importRows(), review = state.rows.filter(row => row.diagnostics.length || incomplete(row) || row.validation_flags.includes('COST_MISMATCH'));
    E.lineCount.textContent = rows.length.toLocaleString('th-TH');
    E.qtyCount.textContent = rows.reduce((sum, row) => sum + row.expected_quantity, 0).toLocaleString('th-TH');
    E.trackingCount.textContent = new Set(rows.map(row => row.tracking_number).filter(Boolean)).size.toLocaleString('th-TH');
    E.skuCount.textContent = new Set(rows.map(row => row.source_sku || row.barcode).filter(Boolean)).size.toLocaleString('th-TH');
    E.problemCount.textContent = rows.filter(row => row.validation_flags.length || row.diagnostics.length).length.toLocaleString('th-TH');
    const counts = {};
    state.rows.flatMap(row => [...row.validation_flags, ...row.diagnostics]).forEach(flag => counts[flag] = (counts[flag] || 0) + 1);
    const parked = state.rows.length - rows.length;
    E.validationSummary.textContent = state.rows.length ? Object.entries(counts).map(([flag, count]) => (labels[flag] || flag) + ': ' + count.toLocaleString('th-TH')).join(' · ') + (parked ? ' · พักไว้ ' + parked + ' แถว (ยังไม่สร้างงานให้แถวที่พัก แก้แล้วนำเข้าเฉพาะแถวที่พัก)' : '') : 'ยังไม่มีข้อมูล';
    E.duplicateConfirmField.hidden = !counts.DUPLICATE_LINE;
    const filtered = E.previewFilter.value === 'REVIEW' ? review : E.previewFilter.value === 'INCOMPLETE' ? state.rows.filter(incomplete) : state.rows;
    E.previewSummary.textContent = 'ตัวอย่าง ' + Math.min(200, filtered.length) + '/' + filtered.length.toLocaleString('th-TH') + ' แถว';
    E.previewBody.innerHTML = filtered.slice(0, 200).map(row => '<tr><td>' + row.line_no + '</td><td>' + esc(row.source_sheet) + '</td><td>' + esc(row.tracking_number) + '</td><td>' + esc(row.source_sku || row.barcode || 'รอจับคู่') + '</td><td>' + esc(row.source_product_name) + '</td><td>' + row.expected_quantity + '</td><td>' + (row.unit_cost > 0 ? money(row.unit_cost) : 'รอต้นทุนจริง') + '</td><td>' + (row.selling_price > 0 ? money(row.selling_price) : '—') + '</td><td><span class="ui-status ' + (row.validation_flags.length || row.diagnostics.length ? 'problem' : 'ready') + '">' + esc([...row.validation_flags, ...row.diagnostics].map(flag => labels[flag] || flag).join(' · ') || 'พร้อมตรวจรับ') + '</span></td></tr>').join('');
    E.exportReviewBtn.disabled = !review.length || state.busy;
    E.createBatchBtn.disabled = state.busy || !canCreate();
    E.createBatchBtn.textContent = parked ? 'สร้างงาน ' + rows.length.toLocaleString('th-TH') + ' แถว (พัก ' + parked + ')' : 'สร้าง Import Batch';
  }
  function exportReview() {
    const rows = state.rows.filter(row => row.diagnostics.length || incomplete(row) || row.validation_flags.includes('COST_MISMATCH'));
    const cell = value => '"' + String(value ?? '').replace(/^\s*[=+@-]/, "'$&").replace(/"/g, '""') + '"';
    const lines = [['sheet','line','tracking','sku','name','quantity','source_unit_price','source_total_price','review'], ...rows.map(row => [row.source_sheet,row.line_no,row.tracking_number,row.source_sku,row.source_product_name,row.expected_quantity,row.source_unit_cost,row.source_total_cost,[...row.validation_flags,...row.diagnostics].map(flag => labels[flag] || flag).join(' · ')])];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'receiving-review.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function loadBranches(){const c=await client();if(!c)return;const {data,error}=await c.from('branches').select('code,name,is_active').eq('is_active',true).order('name');if(error)throw error;state.branches=data||[];E.branchSelect.innerHTML=state.branches.map(b=>`<option value="${esc(b.code)}">${esc(b.name||b.code)}</option>`).join('')}
  function isTimeoutError(err){const m=String(err?.message||err?.details||err||'').toLowerCase();return err?.code==='57014'||m.includes('statement timeout')||m.includes('canceling statement')||m.includes('timeout')}
  function serverSummary(rows){const flags={};let qty=0;for(const r of rows){qty+=Number(r.expected_quantity||0);for(const f of (r.validation_flags||[]))flags[f]=(flags[f]||0)+1}return {expected_lines:rows.length,expected_quantity:qty,validation_summary:{waiting_cost:flags.WAITING_COST||0,waiting_category:flags.WAITING_CATEGORY||0,cost_mismatch:flags.COST_MISMATCH||0,cost_ambiguous:flags.COST_AMBIGUOUS||0,formula_error:flags.FORMULA_ERROR||0,no_name:flags.NO_NAME||0,invalid_qty:flags.INVALID_QTY||0,blocking:(flags.COST_MISMATCH||0)+(flags.COST_AMBIGUOUS||0)+(flags.FORMULA_ERROR||0)+(flags.NO_NAME||0)+(flags.INVALID_QTY||0)}}}
  async function appendAdaptive(c,batchId,chunk,done,total,depth=0){const {error}=await c.rpc('tkn_v5281_append_universal_items',{p_batch_id:batchId,p_items:chunk});if(!error){done.count+=chunk.length;msg(`กำลังบันทึก ${Math.min(done.count,total).toLocaleString('th-TH')}/${total.toLocaleString('th-TH')} รายการ...`);return}if(isTimeoutError(error)&&chunk.length>40&&depth<5){const mid=Math.ceil(chunk.length/2);await appendAdaptive(c,batchId,chunk.slice(0,mid),done,total,depth+1);await appendAdaptive(c,batchId,chunk.slice(mid),done,total,depth+1);return}throw error}
  async function createBatch(){if(state.busy||!importRows().length||!canCreate())return;const c=await client();if(!c)return msg('ไม่พบการเชื่อมต่อฐานข้อมูล','error');const branch=E.branchSelect.value;if(!branch)return msg('กรุณาเลือกสาขา','error');state.busy=true;lockInputs(true);E.createBatchBtn.disabled=true;try{msg('กำลังสร้าง Import Batch...');const source=norm(E.sourceName.value||state.source).toUpperCase().replace(/[^A-Z0-9_-]/g,'_').slice(0,30)||'UNIVERSAL';const {data:begin,error:be}=await c.rpc('tkn_v5281_begin_universal_batch',{p_source:source,p_template:state.template,p_batch_name:norm(E.batchName.value)||state.file.name,p_branch_code:branch,p_source_fingerprint:state.fingerprint,p_source_filename:state.file.name});if(be)throw be;if(begin?.existing&&!begin?.resumed)throw new Error(`DUPLICATE_IMPORT_BATCH: ข้อมูลชุดนี้เคยนำเข้าแล้ว (${begin.batch_code||''})`);const batchId=begin.batch_id;const prepared=importRows().map((r,idx)=>({...r,source_line_key:`${r.source_sheet}:${r.line_no}:${r.tracking_number}:${r.source_sku}:${idx}`,raw_data:{...r.raw_data,source_filename:state.file.name}}));const done={count:0};const BASE_CHUNK=240;for(let i=0;i<prepared.length;i+=BASE_CHUNK){await appendAdaptive(c,batchId,prepared.slice(i,i+BASE_CHUNK),done,prepared.length)}const sum=serverSummary(importRows());msg('กำลังสรุป Import Batch...');const {data:fin,error:fe}=await c.rpc('tkn_v5282_finalize_universal_batch_fast',{p_batch_id:batchId,p_expected_lines:sum.expected_lines,p_expected_quantity:sum.expected_quantity,p_validation_summary:sum.validation_summary});if(fe)throw fe;msg(`สร้าง ${fin.batch_code} สำเร็จ · ${fin.items.toLocaleString('th-TH')} รายการ · ไปหน้าตรวจรับได้แล้ว`,'success');setTimeout(()=>{location.href=`./sort-pack-qr.html?import_batch=${encodeURIComponent(fin.batch_code)}`},0)}catch(err){console.error(err);const text=isTimeoutError(err)?'การบันทึกชุดใหญ่ใช้เวลานานเกินกำหนด ระบบเก็บส่วนที่บันทึกแล้วไว้และสามารถกดสร้าง Import Batch ซ้ำเพื่อ Resume ได้':(err.message||'สร้างชุดงานไม่สำเร็จ');msg(text,'error');E.createBatchBtn.disabled=false}finally{state.busy=false;lockInputs(false);render()}}

  function pick(file) { if (!file || state.busy) return; state.file = file; E.costMode.value = 'reference'; E.costRatio.value = '100'; E.batchName.value = file.name.replace(/\.[^.]+$/, ''); analyze(); }
  E.fileInput.addEventListener('change', () => pick(E.fileInput.files?.[0]));
  for (const event of ['dragenter','dragover']) E.dropZone.addEventListener(event, e => { e.preventDefault(); E.dropZone.classList.add('drag'); });
  for (const event of ['dragleave','drop']) E.dropZone.addEventListener(event, e => { e.preventDefault(); E.dropZone.classList.remove('drag'); });
  E.dropZone.addEventListener('drop', e => pick(e.dataTransfer.files?.[0]));
  E.analyzeBtn.onclick = analyze; E.createBatchBtn.onclick = createBatch;
  for (const id of ['sheetSelect','costMode','costRatio','markupPercent','vatRate','roundPrice']) E[id].addEventListener('change', () => { E.confirmDuplicates.checked = false; rebuild(); });
  for (const id of ['excludeIncomplete','confirmDuplicates','previewFilter']) E[id].addEventListener('change', render);
  E.exportReviewBtn.onclick = exportReview;
  (async () => { try { const access = await window.TKNAuthGuard.requireAccess('product.manage', { loadingText: 'กำลังตรวจสอบสิทธิ์นำเข้า…' }); if (!access) return; await loadBranches(); window.TKNAuthGuard.ready(); msg('พร้อมตรวจไฟล์ Excel / CSV ก่อนสร้างงาน'); } catch (error) { window.TKNAuthGuard.fail(error, () => location.reload()); } })();
})();

(function initTknCodeDownload(global){
  'use strict';
  const VERSION=globalThis.TKN_APP_VERSION||'5.44.1';
  let currentInput=null,renderSequence=0;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cleanFile=v=>String(v||'code').replace(/[^0-9A-Za-zก-๙._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'code';
  const qrEngine=()=>global.QRCode?.toCanvas||global.TKNQR?.toCanvas;
  const blob=(canvas)=>new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(new Error('สร้างไฟล์ PNG ไม่สำเร็จ')),'image/png'));
  function downloadBlob(value,name){const url=URL.createObjectURL(value);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  function fitText(ctx,text,maxWidth,start=34,min=18){let size=start;do{ctx.font=`800 ${size}px Sarabun,Tahoma,sans-serif`;if(ctx.measureText(text).width<=maxWidth)return size;size-=1}while(size>min);return min}
  function normalized(input){
    return{kind:'BOX',title:input.title||input.box_code||'กล่อง',qr:String(input.qr_payload||input.box_code||''),barcode:String(input.box_code||''),meta:input.meta||[input.category_text,input.zone_code&&`โซน ${input.zone_code}`].filter(Boolean).join(' · ')};
  }
  async function renderParts(raw){
    if(raw.kind!=='BOX'){
      const label=await global.TKNProductLabel.create(raw);
      return {item:{kind:'PRODUCT',title:label.model.name,qr:label.model.qr,barcode:label.model.barcode,meta:label.model.costCode},qr:label.qr,bar:label.bar,combined:label.toCanvas(),profile:label.profile};
    }
    if(document.fonts){await Promise.all([500,600,700,800].map(weight=>document.fonts.load(`${weight} 24px Sarabun`)));await document.fonts.ready;}
    const item=normalized(raw);if(!item.qr||!item.barcode)throw new Error('ไม่พบรหัสสำหรับสร้าง QR Code หรือ Barcode');
    const toCanvas=qrEngine();if(typeof toCanvas!=='function')throw new Error('ระบบสร้าง QR Code ยังไม่พร้อม กรุณารีเฟรชหน้า');
    if(typeof global.JsBarcode!=='function')throw new Error('ระบบสร้าง Barcode ยังไม่พร้อม กรุณารีเฟรชหน้า');
    const settings=item.kind==='BOX'?global.TKNPrintPlatform.getBoxSettings():global.TKNPrintPlatform.getProductSettings();
    const profile=global.TKNLabelLayout.productProfile(settings);
    const qr=document.createElement('canvas');await toCanvas(qr,item.qr,{width:profile.qrPx,margin:4,errorCorrectionLevel:'M'});
    const bar=document.createElement('canvas');global.JsBarcode(bar,item.barcode,{format:'CODE128',displayValue:settings.showBarcodeText,font:'Sarabun',fontSize:Math.round(profile.nameFont*settings.dpi/96),textMargin:8,margin:20,width:Math.max(1,Math.round(settings.dpi/150)),height:profile.barcodePx,background:'#fff',lineColor:'#000'});
    // Keep modules on whole pixels. Expand long-code exports instead of compressing bars.
    const leftWidth=Math.max(420,qr.width),rightStart=leftWidth+100;
    const captionFont=Math.round(profile.nameFont*settings.dpi/96),titleY=Math.max(58,captionFont+16),symbolTop=Math.max(105,titleY+captionFont/2+30);
    const symbolHeight=Math.max(420,qr.height,bar.height),captionY=symbolTop+symbolHeight+captionFont+12,metaY=captionY+captionFont+24;
    const combined=document.createElement('canvas');combined.width=Math.max(1200,rightStart+bar.width+55);combined.height=Math.max(720,Math.ceil(metaY+captionFont+90));const columnWidth=combined.width-rightStart-55,columnCenter=rightStart+columnWidth/2,center=combined.width/2;const c=combined.getContext('2d');c.imageSmoothingEnabled=false;c.fillStyle='#fff';c.fillRect(0,0,combined.width,combined.height);c.strokeStyle='#d7dce3';c.lineWidth=3;c.strokeRect(3,3,combined.width-6,combined.height-6);
    const qrBounds=[55+Math.floor((leftWidth-qr.width)/2),Math.ceil(symbolTop+Math.floor((symbolHeight-qr.height)/2)),qr.width,qr.height],barcodeBounds=[rightStart+Math.floor((columnWidth-bar.width)/2),Math.ceil(symbolTop+Math.floor((symbolHeight-bar.height)/2)),bar.width,bar.height];
    combined.dataset.qrBounds=JSON.stringify(qrBounds);combined.dataset.barcodeBounds=JSON.stringify(barcodeBounds);
    c.fillStyle='#111';c.textAlign='center';const size=fitText(c,item.title,combined.width-120,captionFont,12);c.font=`800 ${size}px Sarabun,Tahoma,sans-serif`;c.fillText(item.title,center,titleY);c.drawImage(qr,qrBounds[0],qrBounds[1]);c.drawImage(bar,barcodeBounds[0],barcodeBounds[1]);
    const barcodeCaptionSize=fitText(c,item.barcode,columnWidth,captionFont,8);c.font=`700 ${barcodeCaptionSize}px Sarabun,sans-serif`;c.fillText(item.barcode,columnCenter,captionY);
    const qrCaptionSize=fitText(c,item.qr,leftWidth,captionFont,8);c.font=`700 ${qrCaptionSize}px Sarabun,sans-serif`;c.fillText(item.qr,55+leftWidth/2,captionY);
    const metaText=item.meta||`${item.kind==='BOX'?'QR กล่อง':'QR และ Barcode สินค้า'}`;c.font=`500 ${fitText(c,metaText,combined.width-110,captionFont,8)}px Sarabun,Tahoma,sans-serif`;c.fillStyle='#424a57';c.fillText(metaText,center,metaY);c.font=`600 ${Math.min(captionFont,Math.max(12,Math.floor(combined.width/45)))}px Sarabun,sans-serif`;c.fillStyle='#667085';c.fillText('TKN POS / ERP · รหัสเดียวกับระบบขายและสต็อก',center,combined.height-35);
    return{item,qr,bar,combined,profile};
  }
  function ensureModal(){
    let d=document.getElementById('tknCodeDownloadDialog');if(d)return d;
    d=document.createElement('dialog');d.id='tknCodeDownloadDialog';d.className='tkn-code-dialog';d.innerHTML=`<div class="tkn-code-card"><header><div><small>QR / BARCODE PREVIEW</small><h2 id="tknCodeTitle">ดูและดาวน์โหลดรหัส</h2></div><button type="button" data-code-close aria-label="ปิด">×</button></header><div id="tknCodePreview" class="tkn-code-preview"></div><p id="tknCodeValue" class="tkn-code-value"></p><div class="tkn-code-actions"><button type="button" data-code-download="qr">ดาวน์โหลด QR PNG</button><button type="button" data-code-download="barcode">ดาวน์โหลด Barcode PNG</button><button type="button" class="primary" data-code-download="combined">ดาวน์โหลดแบบรวม PNG</button></div></div>`;document.body.appendChild(d);d.querySelector('[data-code-close]').onclick=()=>d.close();d.addEventListener('click',e=>{if(e.target===d)d.close()});return d;
  }
  async function open(raw){
    currentInput=raw;const sequence=++renderSequence;
    const d=ensureModal(),host=d.querySelector('#tknCodePreview');host.innerHTML='<p>กำลังสร้างตัวอย่าง...</p>';if(!d.open)d.showModal();
    let printLink=d.querySelector('[data-product-print]');if(!printLink){printLink=document.createElement('a');printLink.dataset.productPrint='';printLink.className='tkn-code-print-link';printLink.textContent='ตั้งค่ากระดาษและพิมพ์ป้ายสินค้า';d.querySelector('.tkn-code-actions').after(printLink);}
    const productCode=global.TKNProductPattern?.barcodeValue?.(raw)||'';printLink.hidden=raw.kind==='BOX'||!productCode;printLink.href='./print-labels.html?code='+encodeURIComponent(productCode);
    let controls=d.querySelector('[data-tkn-appearance]');if(!controls){controls=document.createElement('div');controls.dataset.tknAppearance='';host.before(controls);global.TKNPrintPlatform.mountAppearance(controls)}
    d.querySelectorAll('[data-code-download]').forEach(b=>b.disabled=true);
    try{const parts=await renderParts(raw);if(sequence!==renderSequence)return;d.querySelector('#tknCodeTitle').textContent=parts.item.title;host.innerHTML='';host.appendChild(parts.combined);d.querySelector('#tknCodeValue').textContent=`QR: ${parts.item.qr} · Barcode: ${parts.item.barcode} · ป้าย ${parts.profile.width} × ${parts.profile.height} มม.${parts.item.kind==='PRODUCT'&&parts.item.meta?' · ต้นทุนแฝง '+parts.item.meta:''}${parts.profile.adjustedToFit?' (ลดให้พอดีป้าย)':''}`;d.querySelectorAll('[data-code-download]').forEach(b=>{b.disabled=b.dataset.codeDownload==='qr'?!parts.qr:b.dataset.codeDownload==='barcode'?!parts.bar:false;b.onclick=async()=>{try{const type=b.dataset.codeDownload;const canvas=type==='qr'?parts.qr:type==='barcode'?parts.bar:parts.combined;downloadBlob(await blob(canvas),`${cleanFile(parts.item.title)}-${type}.png`)}catch(error){d.querySelector('#tknCodeValue').textContent=error.message}}})}catch(error){if(sequence===renderSequence)host.innerHTML=`<p class="error">${esc(error.message||error)}</p>`}
  }
  const refresh=()=>{if(currentInput&&document.getElementById('tknCodeDownloadDialog')?.open)void open(currentInput)};
  global.addEventListener('tkn-print-settings-change',refresh);
  global.addEventListener('storage',event=>{if(event.key===null||event.key?.startsWith('tkn_print_'))refresh()});
  async function downloadZip(items,prefix='TKN-CODES'){
    if(!Array.isArray(items)||!items.length)throw new Error('กรุณาเลือกรายการอย่างน้อย 1 รายการ');if(typeof global.JSZip!=='function')throw new Error('ระบบ ZIP ยังไม่พร้อม กรุณารีเฟรชหน้า');
    const zip=new global.JSZip();for(let i=0;i<items.length;i+=1){const p=await renderParts(items[i]);zip.file(`${String(i+1).padStart(3,'0')}-${cleanFile(p.item.title)}-${cleanFile(p.item.barcode)}.png`,await blob(p.combined));}
    downloadBlob(await zip.generateAsync({type:'blob',compression:'DEFLATE'}),`${cleanFile(prefix)}-${new Date().toISOString().slice(0,10)}.zip`);
  }
  global.TKNCodeDownload=Object.freeze({version:VERSION,openProduct:p=>open({...p,kind:'PRODUCT'}),openBox:b=>open({...b,kind:'BOX'}),downloadProductZip:items=>downloadZip(items.map(x=>({...x,kind:'PRODUCT'})),'TKN-PRODUCT-CODES'),downloadBoxZip:items=>downloadZip(items.map(x=>({...x,kind:'BOX'})),'TKN-BOX-CODES')});
})(window);

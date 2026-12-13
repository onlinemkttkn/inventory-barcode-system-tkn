(function initTknCodeDownload(global){
  'use strict';
  const VERSION='5.31.30';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cleanFile=v=>String(v||'code').replace(/[^0-9A-Za-zก-๙._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'code';
  const qrEngine=()=>global.QRCode?.toCanvas||global.TKNQR?.toCanvas;
  const blob=(canvas)=>new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(new Error('สร้างไฟล์ PNG ไม่สำเร็จ')),'image/png'));
  function downloadBlob(value,name){const url=URL.createObjectURL(value);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  function fitText(ctx,text,maxWidth,start=34,min=18){let size=start;do{ctx.font=`800 ${size}px Sarabun,Tahoma,sans-serif`;if(ctx.measureText(text).width<=maxWidth)return size;size-=1}while(size>min);return min}
  function normalized(input){
    const kind=input.kind==='BOX'?'BOX':'PRODUCT';
    const pattern=global.TKNProductPattern;
    if(kind==='BOX')return{kind,title:input.title||input.box_code||'กล่อง',qr:String(input.qr_payload||input.box_code||''),barcode:String(input.box_code||''),meta:input.meta||[input.category_text,input.zone_code&&`โซน ${input.zone_code}`].filter(Boolean).join(' · ')};
    const barcode=String(input.barcode_value||pattern?.barcodeValue?.(input)||input.product_code||input.barcode||'');
    return{kind,title:input.label_name||input.name||'สินค้า',qr:String(input.qr_value||pattern?.qrValue?.(input)||(barcode?`TKN-P-${barcode}`:'')),barcode,meta:input.meta||[input.product_type_th,input.brand_name,input.model_name].filter(Boolean).join(' · ')};
  }
  async function renderParts(raw){
    if(document.fonts){await Promise.all([500,600,700,800].map(weight=>document.fonts.load(`${weight} 24px Sarabun`)));await document.fonts.ready;}
    const item=normalized(raw);if(!item.qr||!item.barcode)throw new Error('ไม่พบรหัสสำหรับสร้าง QR Code หรือ Barcode');
    const toCanvas=qrEngine();if(typeof toCanvas!=='function')throw new Error('ระบบสร้าง QR Code ยังไม่พร้อม กรุณารีเฟรชหน้า');
    if(typeof global.JsBarcode!=='function')throw new Error('ระบบสร้าง Barcode ยังไม่พร้อม กรุณารีเฟรชหน้า');
    const qr=document.createElement('canvas');await toCanvas(qr,item.qr,{width:420,margin:4,errorCorrectionLevel:'M'});
    const bar=document.createElement('canvas');global.JsBarcode(bar,item.barcode,{format:'CODE128',displayValue:true,font:'Sarabun',fontSize:22,textMargin:8,margin:20,width:2,height:125,background:'#fff',lineColor:'#000'});
    // Keep modules on whole pixels. Expand long-code exports instead of compressing bars.
    const combined=document.createElement('canvas');combined.width=Math.max(1200,520+bar.width+55);combined.height=720;const columnWidth=combined.width-575,columnCenter=520+columnWidth/2,center=combined.width/2;const c=combined.getContext('2d');c.imageSmoothingEnabled=false;c.fillStyle='#fff';c.fillRect(0,0,combined.width,combined.height);c.strokeStyle='#d7dce3';c.lineWidth=3;c.strokeRect(3,3,combined.width-6,714);
    c.fillStyle='#111';c.textAlign='center';const size=fitText(c,item.title,combined.width-120);c.font=`800 ${size}px Sarabun,Tahoma,sans-serif`;c.fillText(item.title,center,58);c.drawImage(qr,55+Math.floor((420-qr.width)/2),105+Math.floor((420-qr.height)/2));c.drawImage(bar,520+Math.floor((columnWidth-bar.width)/2),165+Math.floor((230-bar.height)/2));
    c.font='700 25px Sarabun,sans-serif';c.fillText(item.barcode,columnCenter,435);c.font='500 24px Sarabun,Tahoma,sans-serif';c.fillStyle='#424a57';c.fillText(item.meta||`${item.kind==='BOX'?'QR กล่อง':'QR และ Barcode สินค้า'}`,columnCenter,485);const qrCaptionSize=fitText(c,item.qr,460,22,12);c.font=`700 ${qrCaptionSize}px Sarabun,sans-serif`;c.fillStyle='#111';c.fillText(item.qr,265,570);c.font='600 20px Sarabun,Tahoma,sans-serif';c.fillStyle='#667085';c.fillText('TKN POS / ERP · รหัสเดียวกับระบบขายและสต็อก',center,665);
    return{item,qr,bar,combined};
  }
  function ensureModal(){
    let d=document.getElementById('tknCodeDownloadDialog');if(d)return d;
    d=document.createElement('dialog');d.id='tknCodeDownloadDialog';d.className='tkn-code-dialog';d.innerHTML=`<div class="tkn-code-card"><header><div><small>QR / BARCODE PREVIEW</small><h2 id="tknCodeTitle">ดูและดาวน์โหลดรหัส</h2></div><button type="button" data-code-close aria-label="ปิด">×</button></header><div id="tknCodePreview" class="tkn-code-preview"></div><p id="tknCodeValue" class="tkn-code-value"></p><div class="tkn-code-actions"><button type="button" data-code-download="qr">ดาวน์โหลด QR PNG</button><button type="button" data-code-download="barcode">ดาวน์โหลด Barcode PNG</button><button type="button" class="primary" data-code-download="combined">ดาวน์โหลดแบบรวม PNG</button></div></div>`;document.body.appendChild(d);d.querySelector('[data-code-close]').onclick=()=>d.close();d.addEventListener('click',e=>{if(e.target===d)d.close()});return d;
  }
  async function open(raw){
    const d=ensureModal(),host=d.querySelector('#tknCodePreview');host.innerHTML='<p>กำลังสร้างตัวอย่าง...</p>';if(!d.open)d.showModal();
    try{const parts=await renderParts(raw);d.querySelector('#tknCodeTitle').textContent=parts.item.title;host.innerHTML='';host.appendChild(parts.combined);d.querySelector('#tknCodeValue').textContent=`QR: ${parts.item.qr} · Barcode: ${parts.item.barcode}`;d.querySelectorAll('[data-code-download]').forEach(b=>b.onclick=async()=>{const type=b.dataset.codeDownload;const canvas=type==='qr'?parts.qr:type==='barcode'?parts.bar:parts.combined;downloadBlob(await blob(canvas),`${cleanFile(parts.item.title)}-${type}.png`)})}catch(error){host.innerHTML=`<p class="error">${esc(error.message||error)}</p>`}
  }
  async function downloadZip(items,prefix='TKN-CODES'){
    if(!Array.isArray(items)||!items.length)throw new Error('กรุณาเลือกรายการอย่างน้อย 1 รายการ');if(typeof global.JSZip!=='function')throw new Error('ระบบ ZIP ยังไม่พร้อม กรุณารีเฟรชหน้า');
    const zip=new global.JSZip();for(let i=0;i<items.length;i+=1){const p=await renderParts(items[i]);zip.file(`${String(i+1).padStart(3,'0')}-${cleanFile(p.item.title)}-${cleanFile(p.item.barcode)}.png`,await blob(p.combined));}
    downloadBlob(await zip.generateAsync({type:'blob',compression:'DEFLATE'}),`${cleanFile(prefix)}-${new Date().toISOString().slice(0,10)}.zip`);
  }
  global.TKNCodeDownload=Object.freeze({version:VERSION,openProduct:p=>open({...p,kind:'PRODUCT'}),openBox:b=>open({...b,kind:'BOX'}),downloadProductZip:items=>downloadZip(items.map(x=>({...x,kind:'PRODUCT'})),'TKN-PRODUCT-CODES'),downloadBoxZip:items=>downloadZip(items.map(x=>({...x,kind:'BOX'})),'TKN-BOX-CODES')});
})(window);

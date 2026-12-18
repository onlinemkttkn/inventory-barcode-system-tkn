const $=id=>document.getElementById(id),KEY='tkn_event_print_settings_v1';
const fmt=n=>Number(n||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export class EventPrinter{
 constructor({onPrinted,onError,onClose}){
  this.onPrinted=onPrinted;this.onError=onError;this.onClose=onClose;this.bill=null;this.printing=false;
  this.style=document.createElement('style');this.style.id='eventReceiptPrintStyle';document.head.append(this.style);
  $('eventPrintSettings').onclick=() => this.openSettings();$('receiptPrintSettings').onclick=() => this.openSettings();
  $('closeEventPrint').onclick=()=>$('eventPrintDialog').close();
  $('eventPrintMode').onchange=() => this.help();
  $('eventPrintForm').onsubmit=event=>{event.preventDefault();this.save();$('eventPrintDialog').close();};
  $('testEventPrint').onclick=()=>{this.save();$('eventPrintDialog').close();this.print(this.testBill()).catch(error=>this.error(error));};
  $('printReceipt').onclick=()=>{if(this.bill)this.print(this.bill).catch(error=>this.error(error));};
  $('closeReceipt').onclick=()=>{if(!this.printing){this.close();this.onClose?.();}};
  $('receiptDialog').addEventListener('cancel',event=>{if(this.printing)event.preventDefault();});
  window.addEventListener('beforeprint',()=>{if(this.bill)this.preparePaper();});
  document.fonts.ready.then(()=>{if(this.bill&&$('receiptDialog').open)this.preparePaper();});this.summary();
 }
 settings(){
  let saved={};try{saved=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch{}
  return {mode:['AUTO','BROWSER','HARDWARE'].includes(saved.mode)?saved.mode:'AUTO',paper:Number(saved.paper||window.TKNHardware?.getSettings().paper_width_mm)===58?58:80};
 }
 browserMode(mode=this.settings().mode){
  if(mode==='BROWSER')return true;if(mode==='HARDWARE')return false;
  return /iPad|iPhone|iPod|Android/i.test(navigator.userAgent)||(navigator.maxTouchPoints>0&&navigator.platform==='MacIntel')||matchMedia('(pointer:coarse)').matches||window.TKNHardware?.getSettings().mode==='BROWSER';
 }
 help(){
  $('eventPrintHelp').textContent=this.browserMode($('eventPrintMode').value)
   ?'ใช้หน้าพิมพ์ของอุปกรณ์: iPhone / iPad เลือกเครื่องพิมพ์ AirPrint ส่วน Android เลือกเครื่องพิมพ์ที่เพิ่มไว้ หรือบันทึกเป็น PDF หากปุ่มพิมพ์ไม่เปิด ให้ใช้เมนูแชร์ → พิมพ์ของเบราว์เซอร์ขณะเปิดบิลนี้'
   :'ใช้เครื่องพิมพ์ที่เชื่อมต่อกับ TKN Hardware บนคอมพิวเตอร์เครื่องนี้ ตั้งค่าและจับคู่อุปกรณ์จากเมนูตั้งค่าเครื่องพิมพ์ก่อนออกงาน';
 }
 summary(){const s=this.settings();$('eventPrinterSummary').textContent=(this.browserMode()?'หน้าพิมพ์ของอุปกรณ์':'TKN Hardware')+' · กระดาษ '+s.paper+' มม.';}
 openSettings(){const s=this.settings();$('eventPrintMode').value=s.mode;$('eventPaperWidth').value=String(s.paper);this.help();$('eventPrintDialog').showModal();}
 save(){localStorage.setItem(KEY,JSON.stringify({mode:$('eventPrintMode').value,paper:Number($('eventPaperWidth').value)===58?58:80}));this.summary();if(this.bill)this.preparePaper();}
 testBill(){return {test:true,event_name:'ทดสอบเครื่องพิมพ์ Event',cashier:'ใบตัวอย่าง ไม่ใช่รายการขาย',cashier_code:'',payload:{receipt_no:'TEST-PRINT',sold_at:new Date().toISOString(),items:[{name:'ตัวอย่างสินค้า ภาษาไทย',product_code:'TKN-TEST',quantity:1,unit_price:20}],total:20,received:100}};}
 html(b){const p=b.payload;return `<h2>เถ้าแก่น้อย ชลบุรี</h2><p style="text-align:center">${esc(b.event_name)}<br>${b.test?'ทดสอบพิมพ์ · ไม่ใช่รายการขาย':'ใบเสร็จรับเงินสด'}</p><p class="receipt-code">${esc(p.receipt_no)}</p>${b.cashier?`<p class="receipt-code">${esc(b.cashier_code)} ${esc(b.cashier)}</p>`:''}<p>${new Date(p.sold_at).toLocaleString('th-TH')}</p><hr>${p.items.map(i=>`<div>${esc(i.name)}</div><small>${esc(i.product_code)}</small><div class="receipt-line"><span>${i.quantity} × ${fmt(i.unit_price)}</span><b>${fmt(i.quantity*i.unit_price)}</b></div>`).join('')}<hr><div class="receipt-line"><b>รวม</b><b>${fmt(p.total)}</b></div><div class="receipt-line"><span>รับเงินสด</span><span>${fmt(p.received)}</span></div><div class="receipt-line"><span>เงินทอน</span><span>${fmt(p.received-p.total)}</span></div><p class="receipt-footer">ขอบคุณที่อุดหนุน</p>`;}
 show(b){
  if(!b?.payload)throw new Error('ไม่พบบิลที่จะพิมพ์');this.bill=b;
  window.TKNLiveUI.html($('receiptPaper'),this.html(b),{scope:b.id||'test-print'});
  $('eventPrintStatus').textContent=b.test?'ใบตัวอย่างสำหรับตรวจเครื่องพิมพ์ ไม่มีการบันทึกยอดขาย':'บันทึกขายแล้ว พิมพ์ซ้ำจากบิลนี้ได้โดยไม่ตัดสต็อกเพิ่ม';
  if(!$('receiptDialog').open)$('receiptDialog').showModal();this.preparePaper();
 }
 close(){if($('receiptDialog').open)$('receiptDialog').close();this.bill=null;}
 preparePaper(){
  const {paper}=this.settings(),font=paper===58?11:12,node=$('receiptPaper');node.style.width=(paper-6)+'mm';node.style.maxWidth='100%';node.style.fontSize=font+'px';
  const height=Math.max(60,Math.ceil(node.scrollHeight*25.4/96+8));
  this.style.textContent=`@media print{@page{size:${paper}mm ${height}mm;margin:0}html,body{width:${paper}mm!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;background:#fff!important;color:#000!important;overflow:visible!important}body>*{display:none!important}body>#receiptDialog[open]{display:block!important;position:static!important;width:${paper}mm!important;max-width:none!important;height:auto!important;max-height:none!important;overflow:visible!important;border:0!important;border-radius:0!important;margin:0!important;padding:3mm!important;background:#fff!important;color:#000!important;box-shadow:none!important}#receiptDialog .receipt-actions,#eventPrintStatus{display:none!important}#receiptPaper{width:100%!important;max-width:none!important;font-size:${font}px!important;line-height:1.5;color:#000!important}#receiptPaper small{color:#000!important}#receiptPaper .receipt-line{break-inside:avoid}dialog::backdrop{display:none!important}}`;
 }
 error(error){$('eventPrintStatus').textContent='ส่งพิมพ์ไม่สำเร็จ กรุณาตรวจเครื่องพิมพ์แล้วพิมพ์บิลนี้ซ้ำ · '+(error.message||error);this.onError?.(error);}
 async print(b,{closeAfter=false}={}){
  if(this.printing)return;this.printing=true;$('printReceipt').disabled=true;$('closeReceipt').disabled=true;$('receiptPrintSettings').disabled=true;
  try{
   this.show(b);let result;
   // Keep the native print call inside the tap handler; no raster/network await on mobile.
   if(this.browserMode()){if(typeof window.print!=='function')throw new Error('เปิดเมนูแชร์ → พิมพ์ของเบราว์เซอร์ขณะเปิดบิลนี้');window.print();result={transport:'BROWSER'};}
   else{const data=await this.raster(b);result=await window.TKNHardware.printRaw(data,{job_name:'Event '+b.payload.receipt_no,paper_width_mm:this.settings().paper});}
   const status=result.transport==='BROWSER'?'BROWSER':'SUBMITTED';if(!b.test)await this.onPrinted(b,status);
   $('eventPrintStatus').textContent=status==='BROWSER'?'เปิดหน้าพิมพ์แล้ว หากยกเลิกหรือยังไม่มีกระดาษออก ให้กดพิมพ์บิลนี้ซ้ำได้':'บริการรับคำสั่งพิมพ์แล้ว กรุณาตรวจใบเสร็จที่เครื่องพิมพ์';
   if(closeAfter&&status!=='BROWSER'){this.close();this.onClose?.();}return result;
  }finally{this.printing=false;$('printReceipt').disabled=false;$('closeReceipt').disabled=false;$('receiptPrintSettings').disabled=false;}
 }
 async raster(b){
  await document.fonts.ready;const width=this.settings().paper===58?384:576,scale=width/576,rows=[],font=26*scale,line=36*scale,measure=document.createElement('canvas').getContext('2d');measure.font=`${font}px Sarabun`;
  const text=s=>{let part='';for(const char of String(s)){if(measure.measureText(part+char).width>width-24*scale){rows.push(part);part=char;}else part+=char;}rows.push(part);};
  text('เถ้าแก่น้อย ชลบุรี');text(b.event_name);text(b.test?'ทดสอบพิมพ์ ไม่ใช่รายการขาย':'ใบเสร็จรับเงินสด');text(b.payload.receipt_no);if(b.cashier)text((b.cashier_code||'')+' '+b.cashier);text(new Date(b.payload.sold_at).toLocaleString('th-TH'));text('--------------------------------');
  for(const i of b.payload.items){text(i.name);if(i.product_code)text(i.product_code);text(`${i.quantity} × ${fmt(i.unit_price)} = ${fmt(i.quantity*i.unit_price)}`);}text('--------------------------------');text('รวม '+fmt(b.payload.total)+' บาท');text('รับเงินสด '+fmt(b.payload.received));text('เงินทอน '+fmt(b.payload.received-b.payload.total));text('ขอบคุณที่อุดหนุน');
  const height=Math.ceil((rows.length+2)*line);if(height>30000)throw new Error('บิลยาวเกินขอบเขตการพิมพ์ กรุณาแบ่งรายการ');
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.fillStyle='#000';ctx.font=`${font}px Sarabun`;rows.forEach((s,i)=>ctx.fillText(s,12*scale,(i+1)*line));
  const pixels=ctx.getImageData(0,0,width,height).data,bytes=[27,64],stride=width/8;
  for(let y=0;y<height;y+=128){const count=Math.min(128,height-y);bytes.push(29,118,48,0,stride&255,stride>>8,count&255,count>>8);for(let row=y;row<y+count;row++)for(let x=0;x<width;x+=8){let byte=0;for(let bit=0;bit<8;bit++){const k=(row*width+x+bit)*4;if(pixels[k]+pixels[k+1]+pixels[k+2]<384)byte|=128>>bit;}bytes.push(byte);}}
  bytes.push(10,10,10,29,86,0);let binary='';for(let n=0;n<bytes.length;n+=8192)binary+=String.fromCharCode(...bytes.slice(n,n+8192));return btoa(binary);
 }
}

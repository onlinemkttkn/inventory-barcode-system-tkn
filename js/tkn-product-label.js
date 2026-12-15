(() => {
 'use strict';
 const ns='http://www.w3.org/2000/svg';
 const preparedLabels=new WeakMap();
 const svgNode=(name,attrs={})=>{const node=document.createElementNS(ns,name);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));return node;};
 const imageFrom=source=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('สร้างภาพฉลากไม่สำเร็จ'));image.src=source;});
 function linesFor(ctx,text,width,maxLines){
  const lines=[''];for(const char of Array.from(String(text).replace(/\s+/g,' ').trim())){const index=lines.length-1;if(ctx.measureText(lines[index]+char).width<=width)lines[index]+=char;else if(lines.length<maxLines)lines.push(char);else{let last=lines[index];while(last&&ctx.measureText(last+'…').width>width)last=last.slice(0,-1);lines[index]=last+'…';break;}}return lines;
 }
 async function create(product, options={}){
  const settings=window.TKNPrintPlatform.normalizeProduct({...window.TKNPrintPlatform.getProductSettings(),...options});
  const model=window.TKNProductPattern.productLabelData(product,settings),profile=window.TKNLabelLayout.productProfile(settings);
  await Promise.all([700,800].map(weight=>document.fonts?.load(`${weight} 16px Sarabun`)));await document.fonts?.ready;
  const dpi=settings.dpi,px=mm=>Math.max(1,Math.round(mm*dpi/25.4));
  const width=px(profile.width),height=px(profile.height),pad=px(profile.padding),available=width-2*pad;
  const gap=px(profile.contentGap),parts=[],texts=[];
  let qr=null,bar=null;
  if(settings.codeMode!=='barcode'){
   const engine=window.QRCode?.toCanvas||window.TKNQR?.toCanvas;
   if(typeof engine!=='function')throw new Error('ระบบสร้าง QR ยังไม่พร้อม');
   const requested=profile.qrPx;
   if(typeof window.QRCode==='function'){
    const probe=new window.QRCode(document.createElement('div'),{text:model.qr,width:requested,height:requested,correctLevel:window.QRCode.CorrectLevel.M});
    if(probe._oQRCode.getModuleCount()+8>requested)throw new Error('QR เล็กเกินความละเอียดเครื่องพิมพ์ กรุณาเพิ่มขนาด QR หรือขนาดป้าย');
   }
   qr=document.createElement('canvas');await engine(qr,model.qr,{width:requested,margin:4,errorCorrectionLevel:'M'});
   parts.push({kind:'qr',canvas:qr,w:qr.width,h:qr.height});
  }
  if(settings.codeMode!=='qr'){
   if(typeof window.JsBarcode!=='function')throw new Error('ระบบสร้าง Barcode ยังไม่พร้อม');
   const svg=svgNode('svg');
   try{window.JsBarcode(svg,model.barcode,{format:'CODE128',displayValue:false,width:1,height:profile.barcodePx,margin:0,marginLeft:10,marginRight:10,background:'#fff',lineColor:'#000'});}
   catch{throw new Error('รหัสนี้ใช้ Barcode CODE128 ไม่ได้ กรุณาเลือก QR อย่างเดียว');}
   const natural=parseFloat(svg.getAttribute('width'));
   const moduleWidth=Math.floor(available/natural);
   if(moduleWidth<1)throw new Error('Barcode ยาวเกินความกว้างป้าย กรุณาใช้ QR อย่างเดียวหรือเพิ่มความกว้างป้าย');
   window.JsBarcode(svg,model.barcode,{format:'CODE128',displayValue:false,width:moduleWidth,height:profile.barcodePx,margin:0,marginLeft:10*moduleWidth,marginRight:10*moduleWidth,background:'#fff',lineColor:'#000'});
   const raster=await imageFrom('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg)));
   bar=document.createElement('canvas');bar.width=parseFloat(svg.getAttribute('width'));bar.height=parseFloat(svg.getAttribute('height'));bar.getContext('2d').drawImage(raster,0,0);
   parts.push({kind:'barcode',canvas:bar,w:bar.width,h:bar.height});
  }
  const measure=document.createElement('canvas').getContext('2d'),font=profile.nameFont*dpi/96;
  function textRows(value,weight,maxLines=1,fit=false){
   let size=font;measure.font=`${weight} ${size}px Sarabun`;
   if(fit)while(size>dpi/96*3&&measure.measureText(value).width>available){size-=.25;measure.font=`${weight} ${size}px Sarabun`;}
   if(fit&&measure.measureText(value).width>available)throw new Error('รหัสสินค้าแสดงไม่ครบ กรุณาเพิ่มความกว้างป้ายหรือซ่อนข้อความรหัสสินค้า');
   for(const line of linesFor(measure,value,available,maxLines))texts.push({text:line,size,weight,h:size*1.15});
  }
  if(settings.showProductCode||settings.showBarcodeText&&settings.codeMode!=='qr')textRows(model.sku,800,1,true);
  if(settings.showName&&profile.density!=='micro')textRows(model.name,800,profile.nameLines);
  if(settings.showPrice&&profile.density!=='micro')textRows('฿'+model.price.toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2}),800);
  const symbolGap=parts.length===2?px(profile.qrBarcodeGap):0;
  const textHeight=texts.reduce((sum,row)=>sum+row.h,0)+Math.max(0,texts.length-1)*gap;
  const symbolHeight=parts.reduce((sum,part)=>sum+part.h,0)+symbolGap;
  const total=symbolHeight+(texts.length?gap:0)+textHeight;
  if(total>height-2*pad+1)throw new Error('ข้อมูลไม่พอดีป้าย กรุณาเพิ่มขนาดป้ายหรือลดขนาด QR / Barcode / ตัวอักษร');
  let y=Math.round((height-total)/2);
  for(const part of parts){part.x=Math.round((width-part.w)/2);part.y=y;y+=part.h+symbolGap;}
  if(parts.length===2)y-=symbolGap;
  y+=texts.length?gap:0;
  for(const row of texts){row.x=width/2;row.y=y+row.size*.88;y+=row.h+gap;}
  const artwork=svgNode('svg',{class:'tkn-product-artwork',viewBox:`0 0 ${width} ${height}`,width:`${profile.width}mm`,height:`${profile.height}mm`,role:'img','aria-label':model.name+' '+model.sku});
  artwork.append(svgNode('rect',{width,height,fill:'#fff'}));
  for(const part of parts)artwork.append(svgNode('image',{x:part.x,y:part.y,width:part.w,height:part.h,href:part.canvas.toDataURL('image/png'),'image-rendering':'pixelated'}));
  for(const row of texts){const text=svgNode('text',{x:row.x,y:row.y,'text-anchor':'middle',fill:'#000'});text.style.setProperty('font',`${row.weight} ${row.size}px Sarabun,sans-serif`,'important');text.textContent=row.text;artwork.append(text);}
  const element=document.createElement('article');element.className='tkn-label-product';element.dataset.productLabel='1';element.dataset.sku=model.sku;element.dataset.qr=model.qr;element.dataset.costCode=model.costCode;element.append(artwork);
  element.style.setProperty('--tkn-label-w',profile.width+'mm');element.style.setProperty('--tkn-label-h',profile.height+'mm');
  const toCanvas=()=>{
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.imageSmoothingEnabled=false;
   for(const part of parts){ctx.drawImage(part.canvas,part.x,part.y);canvas.dataset[part.kind==='qr'?'qrBounds':'barcodeBounds']=JSON.stringify([part.x,part.y,part.w,part.h]);}
   ctx.fillStyle='#000';ctx.textAlign='center';for(const row of texts){ctx.font=`${row.weight} ${row.size}px Sarabun,sans-serif`;ctx.fillText(row.text,row.x,row.y);}
   canvas.dataset.sku=model.sku;canvas.dataset.costCode=model.costCode;return canvas;
  };
  const prepared={model,profile,settings,element,qr,bar,toCanvas};preparedLabels.set(element,prepared);return prepared;
 }
 function clone(element){const copy=element.cloneNode(true);preparedLabels.set(copy,preparedLabels.get(element));return copy;}
 function sheetCanvas(host){
  const labels=[...host.querySelectorAll('[data-product-label]')],first=preparedLabels.get(labels[0]);
  if(!first||labels.some(label=>!preparedLabels.has(label)))throw new Error('กรุณาสร้างตัวอย่างฉลากให้สำเร็จก่อนดาวน์โหลด');
  const {profile,settings}=first,columns=Math.min(labels.length,window.TKNPrintPlatform.fitColumns(settings,profile.width));
  const pixel=mm=>Math.round(mm*settings.dpi/25.4),w=pixel(profile.width),h=pixel(profile.height),gap=pixel(settings.gap),rows=Math.ceil(labels.length/columns);
  const width=columns*w+Math.max(0,columns-1)*gap,height=rows*h+Math.max(0,rows-1)*gap;
  if(width>32767||height>32767||width*height>32000000)throw new Error('ภาพฉลากใหญ่เกินไป กรุณาแบ่งดาวน์โหลดเป็นชุดย่อย');
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  labels.forEach((label,index)=>ctx.drawImage(preparedLabels.get(label).toCanvas(),(index%columns)*(w+gap),Math.floor(index/columns)*(h+gap)));return canvas;
 }
 window.TKNProductLabel=Object.freeze({create,clone,sheetCanvas});
})();

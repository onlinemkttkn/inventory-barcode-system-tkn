(() => {
  'use strict';
  const VERSION=globalThis.TKN_APP_VERSION||'5.44.0';
  const APPEARANCE_KEY='tkn_print_appearance_v1';
  const APPEARANCE_DEFAULTS=Object.freeze({sizeMode:'auto',qrMm:12,barcodeMm:6,fontPx:8});
  const PRODUCT_KEY='tkn_print_platform_product_v5303';
  const BOX_KEY='tkn_print_platform_box_v5303';
  const PRODUCT_DEFAULTS=Object.freeze({printerMode:'AUTO',dpi:300,preset:'label58',customWidth:58,customHeight:38,columns:1,columnsMode:'recommended',gap:2,pageMargin:0,codeMode:'both',conciseName:true,showName:true,showPrice:false,showProductCode:true,showBarcodeText:false});
  const BOX_DEFAULTS=Object.freeze({printerMode:'AUTO',dpi:300,preset:'label58',customWidth:58,customHeight:38,columns:1,gap:2,pageMargin:0,codeMode:'both',copies:1,showDetails:true,showBarcodeText:false});
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(n))?Number(n):min));
  const bool=(v,f)=>typeof v==='boolean'?v:f;
  const knownSettings=(value,defaults)=>Object.fromEntries(Object.entries(defaults).map(([key,fallback])=>[key,value?.[key]??fallback]));
  function read(key,defaults){try{return {...defaults,...JSON.parse(localStorage.getItem(key)||'{}')}}catch{return {...defaults}}}
  function write(key,defaults,value){const clean={...defaults,...value};try{localStorage.setItem(key,JSON.stringify(clean))}catch{};window.dispatchEvent(new CustomEvent('tkn-print-settings-change',{detail:{key,settings:clean}}));return clean}
  function normalizeProduct(v={}){v=knownSettings(v,PRODUCT_DEFAULTS);return {...PRODUCT_DEFAULTS,...v,dpi:[203,300,600].includes(Number(v.dpi))?Number(v.dpi):300,columns:Math.round(clamp(v.columns,1,8)),columnsMode:v.columnsMode==='manual'?'manual':'recommended',gap:clamp(v.gap,0,20),pageMargin:clamp(v.pageMargin,0,30),customWidth:clamp(v.customWidth,20,210),customHeight:clamp(v.customHeight,10,297),codeMode:['qr','both','barcode'].includes(v.codeMode)?v.codeMode:'both',conciseName:bool(v.conciseName,true),showName:bool(v.showName,true),showPrice:bool(v.showPrice,false),showProductCode:bool(v.showProductCode,true),showBarcodeText:bool(v.showBarcodeText,false)}}
  function normalizeBox(v={}){v=knownSettings(v,BOX_DEFAULTS);return {...BOX_DEFAULTS,...v,dpi:[203,300,600].includes(Number(v.dpi))?Number(v.dpi):300,columns:Math.round(clamp(v.columns,1,8)),gap:clamp(v.gap,0,20),pageMargin:clamp(v.pageMargin,0,30),copies:Math.round(clamp(v.copies,1,20)),customWidth:clamp(v.customWidth,20,210),customHeight:clamp(v.customHeight,15,297),codeMode:['qr','both','barcode'].includes(v.codeMode)?v.codeMode:'both',showDetails:bool(v.showDetails,true),showBarcodeText:bool(v.showBarcodeText,false)}}
  const getProductSettings=()=>normalizeProduct(read(PRODUCT_KEY,PRODUCT_DEFAULTS));
  const saveProductSettings=(v)=>write(PRODUCT_KEY,PRODUCT_DEFAULTS,normalizeProduct({...getProductSettings(),...v}));
  const getBoxSettings=()=>normalizeBox(read(BOX_KEY,BOX_DEFAULTS));
  const saveBoxSettings=(v)=>write(BOX_KEY,BOX_DEFAULTS,normalizeBox({...getBoxSettings(),...v}));
  function normalizeAppearance(v={}){const data={...APPEARANCE_DEFAULTS,...v};return {sizeMode:data.sizeMode==='manual'?'manual':'auto',qrMm:clamp(data.qrMm,4,100),barcodeMm:clamp(data.barcodeMm,2,60),fontPx:clamp(data.fontPx,4,24)}}
  const getAppearanceSettings=()=>normalizeAppearance(read(APPEARANCE_KEY,APPEARANCE_DEFAULTS));
  const saveAppearanceSettings=v=>write(APPEARANCE_KEY,APPEARANCE_DEFAULTS,normalizeAppearance({...getAppearanceSettings(),...v}));
  function onSettingsChange(kind,callback){
    const key=kind==='box'?BOX_KEY:PRODUCT_KEY;
    const local=e=>{if(e.detail?.key===APPEARANCE_KEY)callback('appearance')};
    const remote=e=>{if(e.key===key||e.key===APPEARANCE_KEY||e.key===null)callback('storage')};
    window.addEventListener('tkn-print-settings-change',local);window.addEventListener('storage',remote);
    return()=>{window.removeEventListener('tkn-print-settings-change',local);window.removeEventListener('storage',remote)};
  }
  function mountAppearance(host){
    if(!host||host.dataset.appearanceMounted)return;
    host.dataset.appearanceMounted='1';host.classList.add('tkn-print-standard','tkn-appearance');
    host.innerHTML=`<strong>ปรับขนาด QR / Barcode</strong><div class="tkn-print-grid"><label>การปรับขนาด<select data-appearance="sizeMode"><option value="auto">อัตโนมัติตามขนาดป้าย</option><option value="manual">กำหนดเอง</option></select></label><label>ขนาด QR (มม.)<input data-appearance="qrMm" type="number" min="4" max="100" step="0.5"></label><label>ความสูง Barcode (มม.)<input data-appearance="barcodeMm" type="number" min="2" max="60" step="0.5"></label><label>ขนาดตัวอักษร (px)<input data-appearance="fontPx" type="number" min="4" max="24" step="0.5"></label></div><p>บันทึกอัตโนมัติ ใช้ร่วมกันในหน้าป้ายสินค้า แพ็กสินค้า กล่อง และดาวน์โหลด PNG บนอุปกรณ์นี้ หากป้ายเล็ก ระบบจะลดขนาดให้พอดี รหัสสินค้าคงเดิม</p><button type="button" data-appearance-reset>คืนขนาดอัตโนมัติ</button>`;
    const fill=()=>{const settings=getAppearanceSettings();host.querySelectorAll('[data-appearance]').forEach(node=>{node.value=String(settings[node.dataset.appearance]);node.disabled=node.dataset.appearance!=='sizeMode'&&settings.sizeMode==='auto'})};
    host.addEventListener('change',e=>{const key=e.target.dataset.appearance;if(!key)return;const input=e.target;if(!input.checkValidity()){input.reportValidity();fill();return}saveAppearanceSettings({[key]:key==='sizeMode'?input.value:Number(input.value)});fill()});
    host.querySelector('[data-appearance-reset]').onclick=()=>{saveAppearanceSettings(APPEARANCE_DEFAULTS);fill()};
    window.addEventListener('tkn-print-settings-change',e=>{if(e.detail?.key===APPEARANCE_KEY)fill()});
    window.addEventListener('storage',e=>{if(e.key===APPEARANCE_KEY||e.key===null)fill()});fill();
  }
  const initAppearance=()=>document.querySelectorAll('[data-tkn-appearance]').forEach(mountAppearance);
  for(const id of ['paperPreset','labelSizePreset','boxLabelSizePreset']){
    const select=document.getElementById(id);if(!select)continue;
    for(const [value,size] of Object.entries(window.TKNLabelLayout?.PRESETS||{})){
      if([...select.options].some(option=>option.value===value))continue;
      const option=document.createElement('option');option.value=value;option.textContent=`${value.startsWith('a4-')?'A4 · ':''}${size[0]} × ${size[1]} มม.`;
      select.insertBefore(option,[...select.options].find(option=>option.value.toLowerCase()==='custom')||null);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initAppearance,{once:true});else initAppearance();
  function rowPhysicalWidth(settings,width){
    const columns=Math.max(1,Math.round(Number(settings?.columns||1)));
    const gap=Math.max(0,Number(settings?.gap||0));
    const margin=Math.max(0,Number(settings?.pageMargin||0));
    return columns*Number(width||0)+Math.max(0,columns-1)*gap+2*margin;
  }
  function resolvePrintMode(settings,width){
    const mode=String(settings?.printerMode||'AUTO').toUpperCase();
    if(mode==='ROLL'||mode==='SHEET')return mode;
    if(String(settings?.preset||'').startsWith('a4-'))return 'SHEET';
    const total=rowPhysicalWidth(settings,width);
    return total>0 && total<=110 ? 'ROLL' : 'SHEET';
  }
  function fitColumns(settings,width){const mode=resolvePrintMode(settings,width),gap=Number(settings.gap||0),margin=Number(settings.pageMargin||0);return Math.max(1,Math.min(8,Number(settings.columns||1),Math.floor(((mode==='ROLL'?110:210)-2*margin+gap)/(width+gap))))}
  async function capture(element,{scale=null,backgroundColor='#fff'}={}){if(!element)throw new Error('ไม่พบพื้นที่พิมพ์');if(element.querySelector('[data-product-label]'))return window.TKNProductLabel.sheetCanvas(element);if(typeof window.html2canvas!=='function')throw new Error('ระบบสร้าง PNG ยังไม่พร้อม');if(document.fonts?.ready){try{await document.fonts.ready}catch{}}return window.html2canvas(element,{scale:scale??((/box/i.test(element.id)?getBoxSettings():getProductSettings()).dpi/96),backgroundColor,useCORS:true,logging:false})}
  async function downloadPng(element,filename='tkn-label.png'){const canvas=await capture(element);const a=document.createElement('a');a.download=filename;a.href=canvas.toDataURL('image/png');a.click()}
  async function sharePng(element,filename='tkn-label.png'){const canvas=await capture(element);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('สร้างไฟล์ PNG ไม่สำเร็จ');const file=new File([blob],filename,{type:'image/png'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:'TKN Print Label'});return}await downloadPng(element,filename)}
  window.TKNPrintPlatform=Object.freeze({VERSION,PRODUCT_DEFAULTS,BOX_DEFAULTS,APPEARANCE_DEFAULTS,getProductSettings,saveProductSettings,getBoxSettings,saveBoxSettings,getAppearanceSettings,saveAppearanceSettings,normalizeAppearance,mountAppearance,onSettingsChange,normalizeProduct,normalizeBox,rowPhysicalWidth,resolvePrintMode,fitColumns,capture,downloadPng,sharePng});
})();

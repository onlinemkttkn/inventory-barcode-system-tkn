import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export function syncRelease(root=fileURLToPath(new URL('../',import.meta.url))){
  const {version}=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error('Release must use a semantic version');
  fs.writeFileSync(path.join(root,'js/tkn-release.js'),`globalThis.TKN_APP_VERSION=${JSON.stringify(version)};\n`);
  for(const file of fs.readdirSync(root).filter(name=>name.endsWith('.html'))){
    const target=path.join(root,file);let html=fs.readFileSync(target,'utf8');
    if(!html.includes('js/tkn-release.js'))html=html.replace('</head>','<script src="./js/tkn-release.js?v='+version+'"></script>\n</head>');
    if(!html.includes('js/tkn-live-ui.js'))html=html.replace('</head>','<script src="./js/tkn-live-ui.js?v='+version+'"></script>\n</head>');
    if(html.includes('js/app-shell-v5-19.js')&&!html.includes('js/tkn-shell-layout.js'))html=html.replace('</head>','<script src="./js/tkn-shell-layout.js?v='+version+'"></script>\n</head>');
    html=html.replace(/(<(?:script|link)\b[^>]*(?:src|href)=["'])([^"']+)(["'])/gi,(all,prefix,ref,suffix)=>{
      if(/^(?:[a-z]+:|\/\/|#)/i.test(ref))return all;
      const url=new URL(ref,'https://release.invalid/');url.searchParams.set('v',version);
      return prefix+ref.split(/[?#]/)[0]+url.search+url.hash+suffix;
    });
    fs.writeFileSync(target,html);
  }
  const manifestPath=path.join(root,'manifest.webmanifest'),manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  manifest.version=version;const start=new URL(manifest.start_url,'https://release.invalid/');start.searchParams.set('v',version);manifest.start_url='./'+start.pathname.slice(1)+start.search;
  const stampIcon=icon=>{
    const ref=new URL(icon.src,'https://release.invalid/');
    const fingerprint=ref.pathname.match(/-([a-f0-9]{12})\.[a-z]+$/i);
    if(fingerprint){
      if(ref.origin==='https://release.invalid'){
        const actual=createHash('sha256').update(fs.readFileSync(path.join(root,ref.pathname.slice(1)))).digest('hex').slice(0,12);
        if(actual!==fingerprint[1])throw new Error('Icon content changed: give it a new fingerprinted filename');
      }
      ref.searchParams.delete('v');
    }else ref.searchParams.set('v',version);
    return {...icon,src:icon.src.split(/[?#]/)[0]+ref.search+ref.hash};
  };
  manifest.icons=manifest.icons.map(stampIcon);
  for(const shortcut of manifest.shortcuts||[])shortcut.icons=(shortcut.icons||[]).map(stampIcon);
  fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
  return version;
}
if(process.argv[1]===fileURLToPath(import.meta.url))console.log('Release '+syncRelease());

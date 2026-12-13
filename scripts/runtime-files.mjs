import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export const isLegacyPage=name=>/^dashboard-/.test(name)||/-(?:integrated|v\d)/.test(name);
const assetExtension=/\.(?:html|css|js|json|webmanifest|svg|png|jpe?g|gif|webp|ico|ttf|woff2?|csv|txt|pdf|xlsx|wasm)$/i;
const textExtension=/\.(?:html|css|js|json|webmanifest)$/i;

export function collectRuntimeFiles(root=projectRoot){
  const files=new Set(),missing=[],queue=[];
  const add=name=>{if(!files.has(name)){files.add(name);queue.push(name)}};
  const pages=fs.readdirSync(root).filter(name=>name.endsWith('.html')&&!isLegacyPage(name));
  for(const name of [...pages,'manifest.webmanifest','favicon.svg','.nojekyll','assets/fonts/sarabun/OFL.txt'])add(name);
  function resolve(base,reference,strict=false){
    if(!reference||/^(?:[a-z]+:|\/\/|#)/i.test(reference)||reference.includes('${'))return;
    let clean;try{clean=decodeURIComponent(reference.split(/[?#]/)[0])}catch{return}
    if(!clean)return;
    const candidates=base.endsWith('.css')?[path.posix.join(path.posix.dirname(base),clean)]
      :[path.posix.normalize(clean),path.posix.join(path.posix.dirname(base),clean)];
    for(let candidate of [...new Set(candidates)]){
      candidate=candidate.replace(/^\.\//,'');
      const absolute=path.resolve(root,candidate);
      if(!absolute.startsWith(path.resolve(root)+path.sep)&&absolute!==path.resolve(root))continue;
      if(fs.existsSync(absolute)&&fs.statSync(absolute).isDirectory())candidate=path.posix.join(candidate,'index.html');
      if(candidate.endsWith('.html')&&isLegacyPage(path.posix.basename(candidate)))continue;
      if(fs.existsSync(path.join(root,candidate))&&fs.statSync(path.join(root,candidate)).isFile()){add(candidate);return}
    }
    if(strict)missing.push({file:base,reference});
  }
  for(let index=0;index<queue.length;index++){
    const file=queue[index];if(!textExtension.test(file))continue;
    let source=fs.readFileSync(path.join(root,file),'utf8');
    // This list is generated from the graph; old cache entries must not keep dead assets alive.
    if(/^service-worker/.test(file))source=source.replace(/const CORE_ASSETS\s*=\s*\[[\s\S]*?\];/,'');
    if(file.endsWith('.html'))for(const m of source.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g))resolve(file,m[1],true);
    if(file.endsWith('.css'))for(const m of source.matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g))resolve(file,m[1],true);
    for(const m of source.matchAll(/["'`]([^"'`\n<>]+?\.(?:html|css|js|json|webmanifest|svg|png|jpe?g|gif|webp|ico|ttf|woff2?|csv|txt|pdf|xlsx|wasm)(?:[?#][^"'`\s<>]*)?)["'`]/gi)){
      if(assetExtension.test(m[1].split(/[?#]/)[0]))resolve(file,m[1]);
    }
  }
  return {pages:pages.sort(),files:[...files].sort(),missing};
}

export function writeRuntimeCache(root=projectRoot,runtime=collectRuntimeFiles(root)){
  const worker=runtime.files.find(file=>/^service-worker[^/]*\.js$/.test(file));
  if(!worker)throw new Error('No active service worker found');
  const file=path.join(root,worker),source=fs.readFileSync(file,'utf8');
  const entries=runtime.files.map(name=>'./'+name);
  fs.writeFileSync(file,source.replace(/const CORE_ASSETS\s*=\s*\[[\s\S]*?\];/,'const CORE_ASSETS = '+JSON.stringify(entries,null,2)+';'));
  return entries.length;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=collectRuntimeFiles();
  if(process.argv.includes('--write-cache')){console.log('Updated offline cache: '+writeRuntimeCache(projectRoot,result)+' active assets');process.exit(result.missing.length?1:0)}
  console.log(JSON.stringify({...result,count:result.files.length,bytes:result.files.reduce((total,name)=>total+fs.statSync(path.join(projectRoot,name)).size,0)},null,2));
  if(result.missing.length)process.exitCode=1;
}

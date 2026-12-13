import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {collectRuntimeFiles} from './runtime-files.mjs';
const errors=[];const scripts=new Set();let references=0;
const releaseContext={};vm.runInNewContext(fs.readFileSync('js/tkn-release.js','utf8'),releaseContext);
const release=JSON.parse(fs.readFileSync('package.json','utf8')).version;
assert.equal(releaseContext.TKN_APP_VERSION,release,'Run npm run build to synchronize release metadata');
assert.equal(JSON.parse(fs.readFileSync('manifest.webmanifest','utf8')).version,release);
const runtime=collectRuntimeFiles();
for(const entry of runtime.missing)errors.push(`${entry.file}: missing runtime asset ${entry.reference}`);
for(const file of runtime.files.filter(name=>name.endsWith('.js')))scripts.add(path.resolve(file));
const localPath=(base,ref)=>{
 if(/^(?:[a-z]+:|\/\/|#)/i.test(ref))return null;
 return path.resolve(path.dirname(base),decodeURIComponent(ref.split(/[?#]/)[0]));
};
for(const file of fs.readdirSync('.').filter(x=>x.endsWith('.html'))){
 const source=fs.readFileSync(file,'utf8');
 for(const match of source.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)){
  const target=localPath(file,match[1]);if(!target)continue;references++;
  if(!fs.existsSync(target))errors.push(`${file}: missing ${match[1]}`);
  else if(target.endsWith('.js'))scripts.add(target);
 }
 if(source.includes('supabase-config.js') && !source.includes('supabase-settings.js'))errors.push(`${file}: missing central settings`);
}
for(const file of scripts){
 const source=fs.readFileSync(file,'utf8');
 for(const match of source.matchAll(/(?:^|\n)\s*(?:import\s*(?:[^;\n]*?\sfrom\s*)?|export\s+[^;\n]*?\sfrom\s*)['"]([^'"]+)['"]/g)){
  const target=localPath(file,match[1]);if(!target)continue;
  if(!fs.existsSync(target))errors.push(`${path.relative('.',file)}: missing import ${match[1]}`);else scripts.add(target);
 }
 const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8',windowsHide:true});
 if(result.status!==0)errors.push(`${path.relative('.',file)}: ${result.stderr}`);
}
const config=fs.readFileSync('js/supabase-config.js','utf8');
for(const [key,expected]of [['sb_secret_never_publish',false],['sb_publishable_example_public_key_12345',true],['',false]]){
 let instances=0;const window={TKN_SUPABASE_CONFIG:{url:'https://example.supabase.co',publishableKey:key},supabase:{createClient:()=>{instances++;return {};}}};
 vm.runInNewContext(config,{window,URL,atob});
 assert.equal(window.TKN_APP_CONFIG.ready,expected);
 window.TKNInitializeSupabase(window.supabase.createClient);assert.equal(instances,expected?1:0);
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}
else console.log(`PASS ${references} local references, ${scripts.size} JavaScript files, public-key validation, and single client initialization`);

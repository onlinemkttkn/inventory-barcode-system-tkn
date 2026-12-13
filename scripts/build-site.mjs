import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {collectRuntimeFiles,writeRuntimeCache,projectRoot} from './runtime-files.mjs';
import {syncRelease} from './sync-release.mjs';
syncRelease(projectRoot);
const window={};vm.runInNewContext(fs.readFileSync('js/supabase-settings.js','utf8'),{window,Object});
vm.runInNewContext(fs.readFileSync('js/supabase-config.js','utf8'),{window,URL,atob});
if(!window.TKN_APP_CONFIG.ready&&!process.argv.includes('--preview'))throw new Error('Configure the new Supabase project before building a release.');
const runtime=collectRuntimeFiles();
if(runtime.missing.length)throw new Error('Missing runtime assets: '+JSON.stringify(runtime.missing));
writeRuntimeCache(projectRoot,runtime);
const destination=path.resolve(projectRoot,'dist','clean-inventory');
if(path.relative(projectRoot,destination)!==path.join('dist','clean-inventory'))throw new Error('Unexpected build destination');
fs.rmSync(destination,{recursive:true,force:true});fs.mkdirSync(destination,{recursive:true});
for(const file of runtime.files){const target=path.join(destination,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(projectRoot,file),target)}
fs.writeFileSync(path.join(destination,'.nojekyll'),'');
console.log((window.TKN_APP_CONFIG.ready?'Release':'Preview (Supabase connection pending)')+': '+destination+' ('+runtime.files.length+' active files)');

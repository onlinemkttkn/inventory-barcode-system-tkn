import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const window={};vm.runInNewContext(fs.readFileSync('js/supabase-settings.js','utf8'),{window,Object});
vm.runInNewContext(fs.readFileSync('js/supabase-config.js','utf8'),{window,URL,atob});
if(!window.TKN_APP_CONFIG.ready&&!process.argv.includes('--preview'))throw new Error('Configure the new Supabase project before building a release.');
const destination=path.resolve('dist/clean-inventory');fs.mkdirSync(destination,{recursive:true});
for(const file of fs.readdirSync('.')){
 if(/\.(html|css|js|svg|webmanifest)$/.test(file)||file==='.nojekyll')fs.copyFileSync(file,path.join(destination,file));
}
for(const folder of ['assets','css','js'])fs.cpSync(folder,path.join(destination,folder),{recursive:true});
fs.writeFileSync(path.join(destination,'.nojekyll'),'');
console.log((window.TKN_APP_CONFIG.ready?'Release':'Preview (Supabase connection pending)')+': '+destination);

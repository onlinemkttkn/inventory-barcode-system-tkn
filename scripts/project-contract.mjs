import fs from 'node:fs';
import path from 'node:path';
export function projectContract() {
 const scripts=new Set(),tables=new Set(),rpcs=new Set(),selects=[];
 for(const file of fs.readdirSync('.').filter(x=>x.endsWith('.html'))){
  const source=fs.readFileSync(file,'utf8');
  for(const m of source.matchAll(/<script[^>]+src=['"]([^'"]+)['"]/g)){
   if(/^(https?:|\/\/)/.test(m[1]))continue;
   const name=path.resolve(m[1].split('?')[0]);if(fs.existsSync(name))scripts.add(name);
  }
 }
 for(const file of scripts){
  const source=fs.readFileSync(file,'utf8');
  for(const m of source.matchAll(/(?:^|\n)\s*(?:import\s*(?:[^;\n]*?\sfrom\s*)?|export\s+[^;\n]*?\sfrom\s*)['"]([^'"]+)['"]/g)){
   if(!m[1].startsWith('.'))continue;const name=path.resolve(path.dirname(file),m[1].split('?')[0]);if(fs.existsSync(name))scripts.add(name);
  }
  for(const m of source.matchAll(/\.from\(\s*['"](\w+)['"]/g))tables.add(m[1]);
  for(const m of source.matchAll(/\.rpc\(\s*['"](\w+)['"]/g))rpcs.add(m[1]);
  for(const m of source.matchAll(/\brpc:\s*['"](\w+)['"]/g))rpcs.add(m[1]);
  for(const m of source.matchAll(/\.from\(\s*['"](\w+)['"]\s*\)[\s\S]{0,70}?\.select\(\s*(['"`])([\s\S]*?)\2/g)){
   if(/^[\w\s,*]+$/.test(m[3]))selects.push({table:m[1],columns:m[3],file:path.relative('.',file)});
  }
 }
 return {scripts:[...scripts],tables:[...tables],rpcs:[...rpcs],selects};
}

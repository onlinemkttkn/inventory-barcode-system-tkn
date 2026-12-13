import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'};
export function createServer(){return http.createServer(async(req,res)=>{
 try{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const target=path.resolve(root,'.'+name+(name.endsWith('/')?'index.html':''));
  const relative=path.relative(root,target);
  if(relative.startsWith('..') || path.isAbsolute(relative) || relative.split(/[\\/]/).some(x=>(x.startsWith('.') && relative!=='.nojekyll') || ['node_modules','scripts','sql','supabase','test-results','work'].includes(x))) {res.writeHead(403);res.end('Forbidden');return;}
  const contents=await fs.readFile(target);
  res.writeHead(200,{'content-type':types[path.extname(target)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(contents);
 }catch{res.writeHead(404);res.end('Not found');}
});}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||5500);const server=createServer();
 server.listen(port,'127.0.0.1',()=>console.log(`Inventory Barcode: http://127.0.0.1:${port}`));
}

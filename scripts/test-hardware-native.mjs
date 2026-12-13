import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import net from 'node:net';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
if(process.platform!=='win32'){console.log('SKIP native Windows hardware service checks on this platform');process.exit(0)}
const directory=path.resolve('test-results/hardware-native');fs.mkdirSync(directory,{recursive:true});
const compiler=[path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),path.join(process.env.WINDIR,'Microsoft.NET/Framework/v4.0.30319/csc.exe')].find(file=>fs.existsSync(file));
assert.ok(compiler,'Windows .NET compiler required');
const references=['/nologo','/target:exe','/reference:System.ServiceProcess.dll','/reference:System.Web.Extensions.dll'];
const harness=path.join(directory,'SecurityTest.cs');
fs.writeFileSync(harness,`using System;using System.IO;using TknHardwareService;
public static class SecurityTest{
 static void Check(bool ok,string name){if(!ok)throw new Exception(name);}
 public static void Main(string[] args){
  string file=Path.Combine(args[0],"policy-config.json");File.WriteAllText(file,"{\\"port\\":17990,\\"printer_name\\":\\"TEST \\\\\\\\ queue\\",\\"try_pin5\\":false}");
  var c=Config.Load(file);Check(c.HardwareToken.Length==64,"random device token");Check(!c.TryPin5,"preserve pin configuration");
  Check(c.OriginAllowed("https://onlinemkttkn.github.io"),"trusted origin");Check(c.OriginAllowed(null),"native command origin");
  Check(!c.OriginAllowed("https://audit.invalid"),"reject foreign origin");Check(!c.OriginAllowed("null"),"reject opaque origin");
  Check(!c.OriginAllowed("https://onlinemkttkn.github.io.evil.invalid"),"reject origin suffix");Check(!c.OriginAllowed("https://onlinemkttkn.github.io/path"),"reject path origin");
  Check(c.TokenMatches(c.HardwareToken),"valid token");Check(!c.TokenMatches(null)&&!c.TokenMatches(new string('x',64)),"reject missing and wrong token");
  var second=Config.Load(file);Check(second.HardwareToken==c.HardwareToken,"preserve token on restart");Check(second.PrinterName==c.PrinterName,"preserve escaped printer name");
  File.WriteAllText(Path.Combine(args[0],"bad-policy.json"),"{\\"allowed_origins\\":[\\"*\\"]}");bool rejected=false;try{Config.Load(Path.Combine(args[0],"bad-policy.json"));}catch(InvalidDataException){rejected=true;}Check(rejected,"reject wildcard policy");
  Console.WriteLine("PASS native token generation, persistence, exact origins, rejected wildcard and escaped configuration");
 }}
`);
function compile(output,extra=[]){const result=cp.spawnSync(compiler,[...references,'/out:'+output,...extra,path.resolve('hardware-service/Program.cs')],{encoding:'utf8',windowsHide:true});if(result.status!==0)throw new Error(result.stdout+result.stderr)}
const policy=path.join(directory,'SecurityTest.exe');compile(policy,['/main:SecurityTest',harness]);
const policyResult=cp.spawnSync(policy,[directory],{encoding:'utf8',windowsHide:true});assert.equal(policyResult.status,0,policyResult.stderr);console.log(policyResult.stdout.trim());
const executable=path.join(directory,'TKNHardwareService.exe');compile(executable);
const socket=net.createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
const token=crypto.randomBytes(32).toString('hex'),origin='https://onlinemkttkn.github.io';
fs.writeFileSync(path.join(directory,'config.json'),JSON.stringify({port,printer_name:'TKN-SECURITY-TEST-NOT-INSTALLED',hardware_token:token,allowed_origins:[origin],try_pin5:false}));
const child=cp.spawn(executable,['--console'],{cwd:directory,windowsHide:true,stdio:['pipe','pipe','pipe']});let log='';child.stderr.on('data',data=>log+=data);child.stdout.on('data',data=>log+=data);const exited=new Promise(resolve=>child.once('exit',resolve));
try{
 let health;
 for(let attempt=0;attempt<60;attempt++){
  if(child.exitCode!==null)throw new Error('Hardware test server exited: '+log);
  try{health=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(300)});break}catch{await new Promise(resolve=>setTimeout(resolve,50))}
 }
 assert.ok(health?.ok,'Hardware test server did not start: '+log);const data=await health.json();assert.equal(data.version,'1.2.0');assert.equal(data.token_required,true);assert.equal(data.printer_ready,false);assert.equal(data.hardware_token,undefined);
 const base='http://127.0.0.1:'+port;
 async function status(route,method,headers={}){const r=await fetch(base+route,{method,headers,signal:AbortSignal.timeout(3000)});await r.arrayBuffer();return r;}
 assert.equal((await status('/drawer','OPTIONS',{Origin:'https://audit.invalid','Access-Control-Request-Method':'POST'})).status,403);
 const preflight=await status('/drawer','OPTIONS',{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'X-TKN-Hardware-Token'});assert.equal(preflight.status,204);assert.ok(preflight.headers.get('access-control-allow-headers').includes('X-TKN-Hardware-Token'));
 assert.equal((await status('/drawer','POST',{Origin:origin})).status,401);
 assert.equal((await status('/drawer','POST',{Origin:origin,'X-TKN-Hardware-Token':'wrong'})).status,401);
 assert.equal((await status('/drawer','POST',{Origin:'https://audit.invalid','X-TKN-Hardware-Token':token})).status,403);
 assert.equal((await status('/drawer','POST',{Origin:origin,'X-TKN-Hardware-Token':token})).status,503);
 assert.equal((await status('/printers','GET',{Origin:origin,'X-TKN-Hardware-Token':token})).status,200);
 fs.writeFileSync('test-results/hardware-native.json',JSON.stringify({status:'passed',version:data.version,originAndTokenEnforced:true,noPhysicalPrinterCommands:true},null,2));
 console.log('PASS native HTTP service rejects foreign origins, unauthenticated commands and wrong tokens; paired requests use readiness checks');
}finally{
 child.stdin.end('\n');const timer=setTimeout(()=>child.kill(),3000);await exited;clearTimeout(timer);
}

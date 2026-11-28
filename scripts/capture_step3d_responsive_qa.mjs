// V29.1: capture real signed-in staging pages; no fabricated browser sessions.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staging = 'https://jvbulmmdwovtgaxojxhn.supabase.co';
const local = 'http://127.0.0.1:5173';
const env = fs.readFileSync(path.join(root,'.env.local'),'utf8');
const envValue = name => env.split(/\r?\n/).find(line => line.startsWith(name + '='))?.slice(name.length + 1).trim().replace(/^["']|["']$/g,'');
if (envValue('VITE_SUPABASE_URL') !== staging) throw new Error('Refusing a non-staging environment.');
const anon = envValue('VITE_SUPABASE_ANON_KEY');
if (!anon) throw new Error('Missing staging publishable key.');
const manifest = JSON.parse(fs.readFileSync(path.join(root,'.credentials','v25-step2-f27d9f3f4d46.json'),'utf8'));
if (manifest.staging !== staging || manifest.marker !== 'awaaz-v25-step2-qa' || manifest.runId !== 'f27d9f3f4d46') throw new Error('Invalid QA fixture manifest.');
const chrome = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome');
const out = path.join(root,'.credentials','v29-1-browser-qa');
fs.mkdirSync(out,{recursive:true});
const ports = [9288,9289,9290,9291];
const viewports = [[1280,800],[768,1024],[390,844],[320,650]];
const roles = [
 {name:'citizen-a',role:'citizen',login:'/login',workspace:'/dashboard'},
 {name:'kmc-head',role:'head',department:'kmc',login:'/department/login?dept=kmc',workspace:'/department'},
 {name:'kmc-officer',role:'officer',department:'kmc',login:'/department/login?dept=kmc',workspace:'/department'},
 {name:'admin',role:'main_admin',login:'/admin/login',workspace:'/admin/requests'},
];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const request=async url=>fetch(url,{signal:AbortSignal.timeout(3000)});
async function poll(fn,ms,message) {
 const end=Date.now()+ms;
 while(Date.now()<end) {
  try {const r=await fn();if(r)return r;}catch{}
  await sleep(500);
 }
 throw new Error(message);
}
let vite;
const records=[];
async function runRole(item,index) {
 const account=manifest.accounts.find(a=>a.name===item.name);
 if(!account?.id)throw new Error('QA fixture missing: '+item.name);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'awaaz-real-qa-'));
 const port=ports[index];
 const processHandle=spawn(chrome,['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--user-data-dir='+temp,'--no-first-run',local+item.login],{stdio:'ignore'});
 let ws;
 try {
  const page=await poll(async()=>{const r=await request('http://127.0.0.1:'+port+'/json/list');const pages=await r.json();return pages.find(t=>t.type==='page'&&t.url.startsWith(local));},20000,'Chrome CDP unavailable.');
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('CDP connection timeout')),5000);ws.onopen=()=>{clearTimeout(timer);resolve();};ws.onerror=()=>{clearTimeout(timer);reject(new Error('CDP connection failed'));};});
  let seq=0;
  const waiting=new Map();
  ws.onmessage=e=>{const msg=JSON.parse(e.data);if(waiting.has(msg.id)){waiting.get(msg.id)(msg);waiting.delete(msg.id);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{waiting.delete(id);reject(new Error('CDP command timed out: '+method));},10000);waiting.set(id,r=>{clearTimeout(timer);r.error?reject(new Error(r.error.message)):resolve(r.result);});ws.send(JSON.stringify({id,method,params}));});
  await send('Page.enable');await send('Runtime.enable');
  const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error('Browser evaluation failed');return r.result.value;};
  const verify=async()=>evaluate(`(async()=>{
    const cfg=${JSON.stringify({staging,anon,accountId:account.id,role:item.role,department:item.department,workspace:item.workspace})};
    const raw=localStorage.getItem('sb-jvbulmmdwovtgaxojxhn-auth-token');
    if(!raw)return false;
    const token=JSON.parse(raw)?.access_token;
    if(!token)return false;
    const head={apikey:cfg.anon,authorization:'Bearer '+token};
    const u=await fetch(cfg.staging+'/auth/v1/user',{headers:head});
    if(!u.ok)return false;
    const user=await u.json();
    if(user.id!==cfg.accountId)return false;
    const p=await fetch(cfg.staging+'/rest/v1/profiles?select=role&id=eq.'+encodeURIComponent(user.id),{headers:head});
    if(!p.ok)return false;
    const profile=(await p.json())[0];
    if(profile?.role!==(cfg.role==='citizen'?'citizen':cfg.role==='main_admin'?'main_admin':'department_staff'))return false;
    if(cfg.role!=='citizen'){
      const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      const jwt=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')));
      if(jwt.aal!=='aal2')return false;
      const rpc=cfg.role==='main_admin'?'is_main_admin':'v16_staff_operational_access';
      const payload=cfg.role==='main_admin'?{p_user_id:user.id}:{p_user:user.id,p_department:cfg.department,p_required_role:cfg.role};
      const check=await fetch(cfg.staging+'/rest/v1/rpc/'+rpc,{method:'POST',headers:{...head,'content-type':'application/json'},body:JSON.stringify(payload)});
      if(!check.ok||(await check.json())!==true)return false;
    }
    return location.pathname===cfg.workspace;
  })()`);
  console.log('Sign in through the real browser as '+item.name+' using the local QA credentials; complete MFA if requested. No screenshots are taken during sign-in.');
  await poll(verify,180000,'Real authenticated workspace verification timed out for '+item.name);
  for(const [width,height] of viewports){
   await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
   await sleep(500);
   if(!await verify())throw new Error('Authenticated role or route changed.');
   const layout=await evaluate('({width:innerWidth,scrollWidth:document.documentElement.scrollWidth})');
   if(layout.scrollWidth>layout.width+1)throw new Error('Horizontal overflow: '+item.name+' at '+width);
   const png=await send('Page.captureScreenshot',{format:'png'});
   const filename=item.name+'-'+width+'.png';
   fs.writeFileSync(path.join(out,filename),Buffer.from(png.data,'base64'));
   records.push({role:item.role,department:item.department??null,viewport:width,verified:true,overflow:false,screenshot:filename});
  }
  console.log('Sign out using the real portal UI before continuing.');
  await poll(async()=>evaluate("!localStorage.getItem('sb-jvbulmmdwovtgaxojxhn-auth-token')"),90000,'Real sign-out not verified.');
 }finally{
  try{ws?.close();}catch{}
  processHandle.kill();
  await sleep(500);
  try{fs.rmSync(temp,{recursive:true,force:true});}catch{}
 }
}
try{
 // Require a fresh local server started with the verified staging environment.
 try{await request(local);throw new Error('An existing server occupies port 5173; stop it before QA.');}catch(e){if(e.message.includes('occupies'))throw e;}
 vite=spawn(process.execPath,[path.join(root,'node_modules','vite','bin','vite.js'),'--host','127.0.0.1','--port','5173','--strictPort'],{cwd:root,stdio:'ignore',env:{...process.env,VITE_SUPABASE_URL:staging,VITE_SUPABASE_ANON_KEY:anon}});
 await poll(async()=>{const r=await request(local);return r.ok;},30000,'Vite did not start.');
 for(let i=0;i<roles.length;i++)await runRole(roles[i],i);
 fs.writeFileSync(path.join(out,'verified.json'),JSON.stringify(records,null,2));
 console.log('PASS: '+records.length+' authenticated viewport captures and four real sign-outs.');
}catch(e){console.error('FAIL: '+e.message);process.exitCode=1;}
finally{vite?.kill();}

// Build-only staging preparation. Never deploys or creates hosting resources.
import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const dist=resolve('dist');
assert.ok((await stat(join(dist,'index.html'))).isFile(),'Build first: npm run build');
const index=await readFile(join(dist,'index.html'),'utf8');
assert.match(index,/<meta\s+name="robots"\s+content="noindex,nofollow,noarchive"\s*\/?\s*>/i,'Staging shell must be non-indexable');
const headers='/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(self), geolocation=(self), microphone=()\n';
await writeFile(join(dist,'_headers'),headers,'utf8');
await writeFile(join(dist,'robots.txt'),'User-agent: *\nDisallow: /\n','utf8');
let count=0;
async function check(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const file=join(dir,entry.name);
    if(entry.isDirectory()) await check(file);
    else if(entry.isFile()){
      assert.ok((await stat(file)).size<=25*1024*1024,'Static asset exceeds 25 MiB: '+file);
      count++;
    }else throw Error('Unexpected non-file build output: '+file);
  }
}
await check(dist);
assert.ok(count<=20000,'Static asset count exceeds Free plan limit');
console.log('Staging hosting preflight passed: '+count+' files. No deploy or account changes performed.');

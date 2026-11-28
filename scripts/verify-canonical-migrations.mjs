import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/database-recovery/manifest.json'),'utf8'));
const records=manifest.staging_inventory;
if(records.length!==59)throw new Error('Expected 59 recovery records');
const expected=records.map(x=>path.basename(x.canonical_path)).sort();
const actual=fs.readdirSync(path.join(root,'supabase/migrations')).filter(x=>x.endsWith('.sql')).sort();
if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('Canonical migration filenames do not match manifest');
for(const r of records){
 const file=path.resolve(root,r.canonical_path);
 if(!file.startsWith(path.join(root,'supabase/migrations')+path.sep))throw new Error('Unexpected migration path');
 let b=fs.readFileSync(file);
 let sha=createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex');
 if(sha!==r.git_blob_sha && b.includes(0x0d)){
  const normalized=Buffer.from(b.toString('utf8').replace(/\r\n/g,'\n'));
  const normalizedSha=createHash('sha1').update(Buffer.from('blob '+normalized.length+'\0')).update(normalized).digest('hex');
  if(normalizedSha===r.git_blob_sha){
   b=normalized;
   sha=normalizedSha;
  }
 }
 if(sha!==r.git_blob_sha||(r.md5&&createHash('md5').update(b).digest('hex')!==r.md5))throw new Error('Canonical migration checksum mismatch: '+r.canonical_version);
}
const sorted=records.slice().sort((a,b)=>a.canonical_version.localeCompare(b.canonical_version));
const v23=sorted.findIndex(x=>x.version==='20261128071733');
if(sorted[v23-2]?.version!=='20261205000000'||sorted[v23-1]?.version!=='20261206000000')throw new Error('V14/V16 dependency order changed');
console.log('Verified all 59 canonical migration files, content hashes, and V14/V16 dependency order.');

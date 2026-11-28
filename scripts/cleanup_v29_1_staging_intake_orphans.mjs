// V29.1: cleanup the exact 11 independently identified unlinked staging intake objects.
// Requires an exclusive staging maintenance window and a local server-only staging key.
import {createClient} from '@supabase/supabase-js';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const STAGING='https://jvbulmmdwovtgaxojxhn.supabase.co';
const BUCKET='complaint-evidence-private';
const fingerprint='d04d0c7956097acaed1325abbd2f6a88';
const env=await readFile('.credentials/staging_admin.env','utf8');
const value=k=>env.split(/\r?\n/).find(s=>s.startsWith(k+'='))?.slice(k.length+1).trim().replace(/^["']|["']$/g,'');
if(value('SUPABASE_STAGING_URL')&&value('SUPABASE_STAGING_URL')!==STAGING)throw Error('Non-staging environment.');
const frontend=await readFile('.env.local','utf8');
if(frontend.match(/^VITE_SUPABASE_URL=(.*)$/m)?.[1].trim()!==STAGING)throw Error('Wrong frontend staging target.');
const key=value('SUPABASE_STAGING_SERVICE_ROLE_KEY');
if(!key)throw Error('Local staging admin key unavailable.');
const client=createClient(STAGING,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const checked=(r,label)=>{if(r.error)throw Error(label+' failed; inspect staging locally.');return r.data;};
async function inspect(){
 const names=[];
 for(let offset=0;offset<10000;offset+=100){
  const entries=checked(await client.storage.from(BUCKET).list('intake',{limit:100,offset,sortBy:{column:'name',order:'asc'}}),'Storage list');
  for(const e of entries){
   const ts=Date.parse(e.created_at);
   if(ts>=Date.parse('2026-11-28T12:35:18Z')&&ts<=Date.parse('2026-11-28T12:44:07Z')&&/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(e.name))names.push('intake/'+e.name);
  }
  if(entries.length<100)break;
  if(offset===9900)throw Error('Unexpectedly large bucket; stop.');
 }
 names.sort();
 const hash=createHash('md5').update(names.join('|')).digest('hex');
 if(names.length!==11||hash!==fingerprint)throw Error('Candidate set changed; refuse deletion. Expected exactly the independently reviewed 11 objects.');
 const links=checked(await client.from('complaint_evidence').select('storage_path').in('storage_path',names),'Evidence link check');
 if(links.length)throw Error('One or more objects are now linked to complaints; refuse deletion.');
 const count=await client.from('complaints').select('id',{count:'exact',head:true});
 if(count.error||count.count!==0)throw Error('Require a quiescent staging project with zero complaint rows.');
 return names;
}
const names=await inspect();
console.log('Verified candidate count: '+names.length+'; exact set fingerprint matches. No linked evidence.');
if(!process.argv.includes('--apply')){
 console.log('Dry run only. Nothing removed. Apply only with --apply --exclusive-maintenance after confirming no concurrent staging submissions.');
 process.exit(0);
}
if(!process.argv.includes('--exclusive-maintenance'))throw Error('Explicit exclusive staging maintenance confirmation required.');
const finalNames=await inspect();
checked(await client.storage.from(BUCKET).remove(finalNames),'Storage API remove');
for(const name of finalNames){
 const base=name.slice('intake/'.length);
 const entries=checked(await client.storage.from(BUCKET).list('intake',{search:base,limit:100}),'Storage absence check');
 if(entries.some(e=>e.name===base))throw Error('A reviewed object remains; do not claim cleanup.');
}
console.log('Verified removal of the exact 11 reviewed staging objects through the Storage API.');

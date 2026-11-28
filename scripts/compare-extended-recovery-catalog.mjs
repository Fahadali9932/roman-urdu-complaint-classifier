import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.argv[2]) throw new Error('Pass local extended catalog JSON');
const expected=JSON.parse(fs.readFileSync(path.join(root,'docs/database-recovery/staging-extended-catalog.json'),'utf8'));
const actual=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const keys={columns:['schema','relation','name'],constraints:['schema','relation','name'],indexes:['schema','relation','name'],triggers:['schema','relation','name'],views:['schema','relation'],routines:['schema','name','args'],policies:['schema','relation','name']};
let failures=0;
for(const [group,fields] of Object.entries(keys)){
 if(!Array.isArray(actual[group])||!Array.isArray(expected[group]))throw new Error('Missing '+group);
 const key=row=>fields.map(f=>row[f]).join(':');
 const map=new Map(actual[group].map(row=>[key(row),row]));
 if(map.size!==actual[group].length)throw new Error('Duplicate identities in '+group);
 for(const row of expected[group]){
  const id=key(row);
  if(!map.has(id)){console.error(group+' missing '+id);failures++;continue;}
  try{assert.deepEqual(map.get(id),row);}catch{console.error(group+' differs '+id,JSON.stringify({expected:row,actual:map.get(id)}));failures++;}
  map.delete(id);
 }
 for(const id of map.keys()){console.error(group+' unexpected '+id);failures++;}
 console.log(group+': '+expected[group].length+' expected, '+actual[group].length+' actual');
}
if(failures)throw new Error(failures+' definition/structure differences; investigate before release');
console.log('Extended catalog comparison passed; not a substitute for behavioral security tests.');

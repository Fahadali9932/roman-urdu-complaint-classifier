import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const modelFiles = {
 'data/v11/curriculum_runs/run_004/candidate_model.json': 'bd3241e91f80780d72f43911c06be1b4d1f6edd67f3f2f3519e41d1dfcfd556d',
 'data/v11/curriculum_runs/run_006/candidate_model.json': '165b7c21b1a05f870116b35f93144f98ccce9ff8c821d15c66eac3e4f62b5c4c',
 'src/models/v11_candidate_model.json': 'bd3241e91f80780d72f43911c06be1b4d1f6edd67f3f2f3519e41d1dfcfd556d',
 'supabase/functions/submit-classified-complaint/v11_model.json': 'bd3241e91f80780d72f43911c06be1b4d1f6edd67f3f2f3519e41d1dfcfd556d',
};
const normalize = raw => Buffer.from(raw.toString('utf8').replace(/\r\n/g,'\n'));
for(const [path,expected] of Object.entries(modelFiles)){
 const bytes=normalize(readFileSync(path));
 const digest=createHash('sha256').update(bytes).digest('hex');
 assert.equal(digest,expected,'Frozen model identity mismatch: '+path);
 JSON.parse(bytes.toString('utf8'));
 console.log(path+' verified SHA-256 '+digest);
}
const fixtures=[
 ['data/v11/eval_v13_5/v13_5_holdout_2000.jsonl','d54de3cac5aef68f69d28d428292ed85f2929e3f',2000],
 ['data/v11/eval_v13_5/v13_5_three_dept_safety_50.jsonl','736e0691c5e669b9a4b387e00116691a4be60656',50],
];
for(const [path,expected,count] of fixtures){
 const bytes=normalize(readFileSync(path));
 const digest=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(digest,expected,'Holdout Git blob identity mismatch: '+path);
 const rows=bytes.toString('utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,count);
 console.log(path+' verified historical Git blob '+digest+' ('+rows.length+' cases)');
}

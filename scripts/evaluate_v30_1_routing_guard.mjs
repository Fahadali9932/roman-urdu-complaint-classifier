/**
 * One-time candidate policy evaluation against the immutable V13.5 holdouts.
 * Do not use these cases to tune the guard. Historical report remains unchanged.
 * Run004 (deployed family) and Run006 (frozen candidate) are evaluated separately.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {classifyV11RelationAware} from '../supabase/functions/_shared/v11-engine.ts';
import {classifyV13_5} from '../src/services/v13_5/v13_5_engine.ts';
import {applyV30_1RoutingGuard as guard} from '../supabase/functions/_shared/v30_1-routing-guard.ts';
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const jsonl=path=>fs.readFileSync(path,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const root='data/v11/eval_v13_5/';
const primary=jsonl(root+'v13_5_holdout_2000.jsonl');
const safety=jsonl(root+'v13_5_three_dept_safety_50.jsonl');
assert.equal(primary.length,2000);assert.equal(safety.length,50);
const models=[
 ['Run004+V11 runtime candidate',read('data/v11/curriculum_runs/run_004/candidate_model.json'),classifyV11RelationAware],
 ['Run006+V13.5 research candidate',read('data/v11/curriculum_runs/run_006/candidate_model.json'),classifyV13_5],
];
const same=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
for(const [name,model,predict] of models){
 let held=0,auto=0,autoExact=0,baseExact=0,newlyHeld=0,guardHolds=0;
 const byCategory={};
 for(const item of primary){
  const base=predict(item.text,model);
  const result=guard(item.text,base.allDetectedDepartments??base.departments);
  const hold=base.needsReview===true||result.hold||base.departments.length===0;
  const expected=item.expected;
  if(same(base.departments,expected))baseExact++;
  if(hold)held++;else{auto++;if(same(result.autoDepartments,expected))autoExact++;}
  if(result.hold)guardHolds++;
  if(result.hold&&!base.needsReview&&base.departments.length>0)newlyHeld++;
  const bucket=byCategory[item.category]??={total:0,held:0,autoExact:0};bucket.total++;
  if(hold)bucket.held++;else if(same(result.autoDepartments,expected))bucket.autoExact++;
  if(result.autoDepartments.length>2)throw Error('Automatic routing cap exceeded');
 }
 let safetyHeld=0,completeCandidates=0,guardHeld=0;
 for(const item of safety){
  const base=predict(item.text,model);
  const result=guard(item.text,base.allDetectedDepartments??base.departments);
  if(base.needsReview||result.hold||base.departments.length===0)safetyHeld++;
  if(result.hold)guardHeld++;
  if(item.expected.every(d=>result.reviewCandidates.includes(d)))completeCandidates++;
 }
 console.log('V30_1_RESULT '+JSON.stringify({name,primary:{total:primary.length,baseExact,held,auto,autoExact,newlyHeld,guardHolds,byCategory},safety:{total:safety.length,held:safetyHeld,guardHeld,completeCandidates}}));
 // Do not claim candidate readiness unless all true three-dept cases were
 // withheld and candidate IDs captured; manual triage load must also be reviewed.
 if(safetyHeld!==50||completeCandidates!==50)process.exitCode=1;
}

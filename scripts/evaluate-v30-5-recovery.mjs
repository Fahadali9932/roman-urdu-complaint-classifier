import fs from 'node:fs';
import assert from 'node:assert/strict';
import { classifyV11RelationAware } from '../supabase/functions/_shared/v11-engine.ts';
import { classifyV13_5 } from '../src/services/v13_5/v13_5_engine.ts';
import { classifyIndependentRecovery } from '../src/services/v30_5/independentIssueRecovery.ts';

const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const jsonl=p=>fs.readFileSync(p,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const root='data/v11/eval_v13_5/';
const primary=jsonl(root+'v13_5_holdout_2000.jsonl');
const safety=jsonl(root+'v13_5_three_dept_safety_50.jsonl');
assert.equal(primary.length,2000);assert.equal(safety.length,50);
const models=[
 ['Run004+V11',read('data/v11/curriculum_runs/run_004/candidate_model.json'),classifyV11RelationAware],
 ['Run006+V13.5',read('data/v11/curriculum_runs/run_006/candidate_model.json'),classifyV13_5],
];
const same=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
for(const [name,model,predict] of models){
 let baselineExact=0,detectedExact=0,held=0,autoExact=0,auto=0,falseExtra=0,missed=0,improved=0,regressed=0;
 let safetyHeld=0,safetyDetected=0,safetyReview=0;
 for(const item of primary){
  const base=predict(item.text,model);
  const r=classifyIndependentRecovery(item.text,model,base);
  const expected=item.expected;
  const a=same(base.allDetectedDepartments??base.departments,expected),b=same(r.detectedDepartments,expected);
  baselineExact+=Number(a);detectedExact+=Number(b);improved+=Number(!a&&b);regressed+=Number(a&&!b);
  falseExtra+=Number(r.detectedDepartments.some(d=>!expected.includes(d)));
  missed+=Number(expected.some(d=>!r.detectedDepartments.includes(d)));
  if(r.needsReview)held++;else{auto++;autoExact+=Number(same(r.autoDepartments,expected));}
  assert.ok(r.autoDepartments.length<=2);
 }
 for(const item of safety){
  const base=predict(item.text,model),r=classifyIndependentRecovery(item.text,model,base);
  safetyHeld+=Number(r.needsReview&&r.autoDepartments.length===0);
  safetyDetected+=Number(item.expected.every(d=>r.detectedDepartments.includes(d)));
  safetyReview+=Number(item.expected.every(d=>r.reviewCandidates.includes(d)));
  assert.ok(r.autoDepartments.length<=2);
 }
 console.log('V30_5_RESULT '+JSON.stringify({name,primary:{total:primary.length,baselineExact,detectedExact,improved,regressed,held,auto,autoExact,falseExtra,missed},safety:{total:safety.length,held:safetyHeld,detectedAll:safetyDetected,reviewCandidatesAll:safetyReview}}));
 if(safetyHeld!==50||safetyDetected!==50||detectedExact<baselineExact)process.exitCode=1;
}

// Do not confuse reproduction of a historical result with release readiness.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const original=JSON.parse(fs.readFileSync('data/v11/eval_v13_5/v13_5_evaluation_report.json','utf8'));
const actual=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
assert.equal(actual.primary_benchmark.totalCases,2000);
assert.equal(actual.safety_suite.totalCases,50);
const fields=['exactAccuracy','macroF1','falseExtraRate','missedDeptRate'];
let changed=false;
for(const [key,value] of Object.entries(original.primary_benchmark.systems)){
 const result=actual.primary_benchmark.systems[key];
 assert.ok(result,'Missing system '+key);
 const metrics=Object.fromEntries(fields.map(f=>[f,{historical:value[f],reproduced:result[f]}]));
 console.log(key+' '+JSON.stringify(metrics));
 if(fields.some(f=>value[f]!==result[f]))changed=true;
}
for(const [key,result] of Object.entries(actual.safety_suite.systems)){
 console.log(key+' '+JSON.stringify({flagged:result.flaggedCount,evidencePreserved:result.evidencePreservedCount,zeroTruncation:result.zeroTruncationVerified,total:result.totalCases}));
}
if(changed)console.warn('Historical metrics changed; independent review required. No model promoted.');
const safety=actual.safety_suite.systems.safety_System4;
assert.ok(safety,'Missing Run006+V13.5 safety result');
// This is a deliberately visible release gate, not an attempt to manufacture green CI.
assert.equal(safety.zeroTruncationVerified,50,'Release gate: not all three-independent-department fixtures were withheld from automatic dispatch');
assert.equal(safety.evidencePreservedCount,50,'Release gate: not all three-independent-department evidence was preserved');

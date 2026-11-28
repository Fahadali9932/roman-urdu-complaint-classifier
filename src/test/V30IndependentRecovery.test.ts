import { describe,expect,it } from 'vitest';
import { decideIndependentRecovery, splitIndependentScopes } from '../services/v30_5/independentIssueRecovery';

describe('V30.5 independent evidence policy',()=>{
  it('keeps all three grounded departments in review, never truncates',()=>{
    const text='Bijli band hai. Pani ki supply band hai. Gas leak hai.';
    const scopes=splitIndependentScopes(text);
    const r=decideIndependentRecovery(text,{departments:['kelectric'],needsReview:false},scopes,[
      {department:'kwsc',scope:1,support:'model_and_relation'},
      {department:'ssgc',scope:2,support:'two_relation_engines'},
    ]);
    expect(r.detectedDepartments).toEqual(['kelectric','kwsc','ssgc']);
    expect(r.autoDepartments).toEqual([]);
    expect(r.needsReview).toBe(true);
  });
  it('permits evidence-backed second department in a research candidate',()=>{
    const text='Gas band hai aur road toot gayi.';
    const r=decideIndependentRecovery(text,{departments:['ssgc'],needsReview:false},splitIndependentScopes(text),[
      {department:'kmc',scope:1,support:'model_and_relation'},
    ]);
    expect(r.autoDepartments).toEqual(['kmc','ssgc']);
  });
  it('does not turn a causal consequence into an independent defect',()=>{
    const text='Bijli band hai jis ki wajah se pani ki motor band hai aur tanki khaali hai.';
    const scopes=splitIndependentScopes(text);
    expect(scopes.map(x=>x.independent)).toEqual([true,false,false]);
    const r=decideIndependentRecovery(text,{departments:['kelectric'],needsReview:false},scopes,[{department:'kwsc',scope:1,support:'two_relation_engines'}]);
    expect(r.detectedDepartments).toEqual(['kelectric']);
  });
  it('requires an explicit new independent scope to recover a globally suppressed domain',()=>{
    const text='Bijli band hai. Pani band hai.';
    const base={departments:['kelectric'] as const,needsReview:false,suppressedDepartments:['kwsc'] as const};
    const r=decideIndependentRecovery(text,{...base,departments:[...base.departments],suppressedDepartments:[...base.suppressedDepartments]},splitIndependentScopes(text),[{department:'kwsc',scope:1,support:'model_and_relation'}]);
    expect(r.detectedDepartments).toEqual(['kelectric']);
    const explicit='Bijli band hai jis se motor band hai; alag se pani ki main line phat gayi.';
    const scopes=splitIndependentScopes(explicit);
    expect(scopes.at(-1)?.independent).toBe(true);
    expect(scopes.at(-1)?.explicit).toBe(true);
  });
  it('preserves prior manual review and out-of-scope protection',()=>{
    const text='Gas leak hai aur pani band hai.';
    const scopes=splitIndependentScopes(text);
    const evidence=[{department:'kwsc' as const,scope:1,support:'model_and_relation' as const}];
    expect(decideIndependentRecovery(text,{departments:['ssgc'],needsReview:true},scopes,evidence).autoDepartments).toEqual([]);
    expect(decideIndependentRecovery(text,{departments:[],needsReview:true,reviewReason:'OUT_OF_SCOPE'},scopes,evidence).detectedDepartments).toEqual([]);
  });
});

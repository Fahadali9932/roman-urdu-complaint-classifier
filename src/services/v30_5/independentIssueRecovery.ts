/**
 * Experimental V30.5 independent-issue recovery.
 * Uses frozen classifier and per-scope evidence. Not wired to intake.
 * A third detected domain is retained for human triage, never truncated.
 */
import { analyzeComplaintRelationAware, classifyV11RelationAware, type DepartmentId, type V11ModelArtifact } from '../../../supabase/functions/_shared/v11-engine';
import { buildIssueRelationGraph } from '../v13_4/issueRelationGraph';
import { applyV30_1RoutingGuard } from '../../../supabase/functions/_shared/v30_1-routing-guard';

export type IssueScope = { text: string; independent: boolean; explicit: boolean };
export type CandidatePrediction = { departments: DepartmentId[]; allDetectedDepartments?: DepartmentId[]; needsReview: boolean; reviewReason?: string | null; suppressedDepartments?: DepartmentId[] };
type LocalEvidence = { department: DepartmentId; scope: number; support: 'model_and_relation' | 'two_relation_engines' };

const explicit = /^(?:aur\s+)?(?:alag\s+se|alag\s+masl[aeoy]|doosr[ai]\s+(?:masl[aeoy]|shikayat|taraf)|teesr[ai]\s+(?:masl[aeoy]|shikayat)|ek\s+aur\s+masla|in\s+addition|separately|independently|another\s+(?:issue|problem)|jabke|whereas)\b/i;
const causal = /^(?:(?:jis|is|us|in|un)\s*(?:(?:ki|k|ke)\s*)?(?:(?:wajah|waja|wajeh)\s*)?(?:se|say)|(?:is|isi|us|usi)\s*(?:liye|lye)|kyun\s*ke|because|therefore|as\s+a\s+result|due\s+to|resulting\s+in|ke\s+sabab|ke\s+bais|ki\s+wajah\s+se|(?:hone|phatne|girne|tootne|band\s+hone)\s+se)\b/i;
const boundaries = /([.!?;\n]+|,|\b(?:aur\s+)?(?:alag\s+se|alag\s+masl[aeoy]|doosr[ai]\s+(?:masl[aeoy]|shikayat|taraf)|teesr[ai]\s+(?:masl[aeoy]|shikayat)|ek\s+aur\s+masla|in\s+addition|separately|independently|another\s+(?:issue|problem)|jabke|whereas)\b|\b(?:(?:jis|is|us|in|un)\s*(?:(?:ki|k|ke)\s*)?(?:(?:wajah|waja|wajeh)\s*)?(?:se|say)|(?:is|isi|us|usi)\s*(?:liye|lye)|kyun\s*ke|because|therefore|as\s+a\s+result|due\s+to|resulting\s+in|ke\s+sabab|ke\s+bais|ki\s+wajah\s+se|(?:hone|phatne|girne|tootne|band\s+hone)\s+se)\b|\b(?:aur|and|lekin|magar|but)\b)/gi;

/** Preserve causal dependence across additive connectors. Only an explicit
 * independence marker resets a dependent sequence; ambiguous scopes cannot
 * create additional automatic routing candidates. */
export function splitIndependentScopes(raw: string): IssueScope[] {
  const parts = raw.normalize('NFKC').split(boundaries);
  const scopes: IssueScope[] = [];
  let dependent = false, isExplicit = false;
  for (let i=0;i<parts.length;i++) {
    const value=parts[i].trim();
    if (!value) continue;
    if (i%2===1) {
      if (explicit.test(value)) { dependent=false; isExplicit=true; }
      else if (causal.test(value)) { dependent=true; isExplicit=false; }
      else if (/^[.!?;\n]+$/.test(value)) { isExplicit=false; }
      continue;
    }
    scopes.push({text:value,independent:!dependent,explicit:isExplicit});
    isExplicit=false;
  }
  return scopes;
}

export function decideIndependentRecovery(
  raw: string,
  base: CandidatePrediction,
  scopes: IssueScope[],
  evidence: LocalEvidence[],
) {
  const selected = [...new Set(base.allDetectedDepartments ?? base.departments)].sort();
  const detected = new Set<DepartmentId>(selected);
  const suppressed = new Set(base.suppressedDepartments ?? []);
  const accepted: LocalEvidence[] = [];
  if (base.reviewReason !== 'OUT_OF_SCOPE') {
    for (const item of evidence) {
      const scope=scopes[item.scope];
      if (!scope?.independent || (suppressed.has(item.department) && !scope.explicit)) continue;
      detected.add(item.department);
      accepted.push(item);
    }
  }
  const departments=[...detected].sort();
  const guard=applyV30_1RoutingGuard(raw,departments);
  const hold=base.needsReview || departments.length===0 || departments.length>2 || guard.hold;
  return {
    detectedDepartments:departments,
    autoDepartments:hold?[]:departments,
    reviewCandidates:[...new Set([...departments,...guard.reviewCandidates])].sort(),
    needsReview:hold,
    recoveredDepartments:departments.filter(d=>!selected.includes(d)),
    evidence:accepted,
  };
}

/** Require local agreement, not simply mentions of civic vocabulary. */
export function classifyIndependentRecovery(raw: string, artifact: V11ModelArtifact, base: CandidatePrediction = classifyV11RelationAware(raw,artifact)) {
  const scopes=splitIndependentScopes(raw);
  const evidence:LocalEvidence[]=[];
  if (scopes.length>1 && base.reviewReason!=='OUT_OF_SCOPE') {
    for (const [index,scope] of scopes.entries()) {
      if (!scope.independent || scope.text.split(/\s+/).length<2) continue;
      const relation=analyzeComplaintRelationAware(scope.text);
      if (relation.review_reason==='OUT_OF_SCOPE') continue;
      const grounded=new Set(relation.issue_candidates.filter(x=>x.is_actionable && !x.negation_scope && !x.is_contextual_landmark && !x.is_historical_or_resolved && x.mention_type==='actionable_defect' && x.department).map(x=>x.department!));
      const graph=buildIssueRelationGraph(scope.text);
      const graphGrounded=new Set(graph.actionableDepartments);
      const local=classifyV11RelationAware(scope.text,artifact);
      const localSelected=new Set(local.departments);
      for (const department of artifact.departments) {
        const a=grounded.has(department), b=graphGrounded.has(department), c=localSelected.has(department);
        if ((a||b)&&c) evidence.push({department,scope:index,support:'model_and_relation'});
        else if (a&&b) evidence.push({department,scope:index,support:'two_relation_engines'});
      }
    }
  }
  return decideIndependentRecovery(raw,base,scopes,evidence);
}

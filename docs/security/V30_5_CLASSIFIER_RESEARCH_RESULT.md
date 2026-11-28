# V30.5 independent-issue research result

Evaluated candidate commit `c0bf58d` on the existing immutable 2,000-case holdout and 50-case three-department safety holdout. GitHub Actions run 46158757750. Model/holdout integrity passed before and after; TypeScript and five policy unit tests passed. No training or promotion.

| Model | Baseline exact-set | Candidate detected exact-set | Improved | Regressed | True three-department held | All three genuinely detected |
|---|---:|---:|---:|---:|---:|---:|
| Run004 + V11 | 1248/2000 (62.4%) | 1276/2000 (63.8%) | 28 | 0 | 37/50 | 14/50 |
| Run006 + V13.5 | 1265/2000 (63.25%) | 1377/2000 (68.85%) | 137 | 25 | 34/50 | 16/50 |

Candidate review sets contained all expected departments in 37/50 and 34/50 respectively; this is not equivalent to confirmed fault detection. Candidate automatic routing stayed capped at two; Run004 auto-correct 1127/1589, Run006 auto-correct 1160/1536. Both candidate release gates failed. **Do not deploy or tune against the frozen holdout.** Further correction requires independently authored development cases, targeted reasoning improvements, and a genuinely new independent evaluation set to assess generalization. Preserve the current review guard and immutable artifacts.

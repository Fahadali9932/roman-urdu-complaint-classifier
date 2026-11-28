# V29.1 corrective checkpoint — 2026-11-28

## Release verdict: PARTIAL / DO NOT MERGE OR DEPLOY
This is a corrective branch, not a release-ready build. Base V29 remains unchanged. Draft review PR #3. No production Supabase changes, classifier retraining, public deployment, or local Windows workspace changes.

## Verified staging changes
- Applied migration 20261128130657 only to staging: legacy start/review operations delegate to canonical V19 operational effects. Private helper execution is denied to anonymous, authenticated and service-role callers directly. Legacy exception approval retains a documented reason; legacy rejection uses the existing canonical 24-hour correction default.
- Rollback-only database suites: legacy workflow 23/23, legacy correction 24/24, warning-exception workflow 24/24, existing dual-department regression 26/26; 97 assertion executions (overlapping suites), plus 9 private-helper privilege checks. These used QA identities with simulated JWT claims and synthetic evidence metadata, not authenticated HTTP/browser or binary uploads.
- SQL rollback, applied migration source and test fixtures are recorded under docs/security.
- The 10 existing QA users were retained. No temporary complaints or work orders remain.
- Security advisor findings remain open and were not declared resolved.

## Corrective source committed
- Removed fabricated citizen photo, fixed coordinates and FormData decoration; restored missing geo modules; wired a required photo and explicitly confirmed actual coordinates to the citizen form. Manual coordinates and device location are supported. Real-world photo authenticity cannot be inferred merely from file checks.
- Updated multipart fixture assertions and missing-evidence tests.
- Hardened live administrator and department session checks, isolated demo logic, and guarded protected routes before mounting. Full browser and forced-password workflow tests are pending.
- Replaced fabricated browser QA with a real-login/MFA-assisted harness for all four roles and four viewport sizes. Reworked HTTP integration source to use the actual hosted officer evidence endpoint and distinct local photo fixtures; no service-role proof upload. These revised harnesses have NOT been executed against staging.
- Scoped cleanup logic: exact created complaint/evidence IDs, and only independently verified QA recipients during an explicitly exclusive test run. Removed broad notification-title deletion.
- Audited 11 remaining unlinked citizen evidence objects. Added a dry-run-first cleanup script restricted to the exact fingerprint and staging project, with supported Storage API removal and post-check. It has NOT been executed; all 11 objects remain. Never delete storage metadata directly in SQL.
- Restored complaintUnderstanding.ts from existing V23 reconciliation source (blob 57f507d44a90e67d03f6b98fe08959b6043e974a); repaired reported unused imports, dashboard state callback and incorrect status-service signature in flag modal. These are candidate source repairs, not verified compiler passes. Existing review service persistence and status transaction behavior still need examination; no autonomous retraining permitted.

## Clean-checkout CI
Added free standard GitHub-hosted public-repository regression workflow, read-only repository permissions, no deployment, no secret-dependent jobs. Run 46148479036, commit 65a4d00: npm ci PASS; lint PASS; QA syntax PASS; TypeScript/build FAIL; Vitest 29 of 51 suites passed (22 failed, primarily missing complaintUnderstanding source); Python FAIL (numpy/joblib and frozen model file unavailable); edge boundary FAIL (5 notification cases, including authorization and rendered remarks). Do not use the previous local 779-test claim for the tracked repository. Later source repairs committed; their CI results have not been independently confirmed. Edge notification boundary failures remain release blockers; do not weaken tests.

## Portal reconciliation
V23 reconciliation branch contains the newer V19 head/officer components but substantially diverges from V29 (comparison observed 147/33 commits). Its head component synthesizes proof IDs, stock-photo URLs and fallback GPS accuracy/distance; officer component falls back to another directory identity and sample notifications. Do not wholesale merge or activate this code. Reconcile the approved layout with authoritative live evidence, current user identity and actual notification records, then build and verify. No V19 layout migration was performed in this checkpoint.

## Remaining gates
1. Obtain clean CI across tracked repository: restore missing compatible source/model artifacts with recorded identity, Python dependencies, fix notification boundary tests against correct contracts. No retraining.
2. Reconcile the actual V19 portal component dependencies and eliminate fabricated data.
3. Run genuine authenticated browser QA and HTTP evidence workflow using local staging credentials kept private; confirm forced password changes, MFA and sign-out. Four viewport sizes; real photo fixtures, not synthetic browser sessions.
4. Run guarded storage cleanup and recheck the database/storage state.
5. Confirm full live staged lifecycle and release security gates before merging. No hosting deployment authorized at this phase.

# V30.2 staging reconciliation — 2026-11-28

## Scope

This is a read-only reconciliation of the Awaaz-e-Awam staging project
(`jvbulmmdwovtgaxojxhn`). It makes no production changes, does not deploy an
Edge Function or frontend, does not retrain or promote either frozen
classifier, and does not create paid resources.

## Verified staging migration lineage

| Version | Recorded staging migration | Reconciliation status |
| --- | --- | --- |
| `20261128111124` | `v26_restore_verified_closure_without_public_bypass` | Present |
| V27 | Two-department lifecycle QA checkpoint | No schema migration was recorded; its rollback-only QA artifact remains the evidence source |
| `20261128111604` | `v28_synchronize_deadline_and_ranking` | Present |
| `20261128130657` | `v29_1_canonicalize_legacy_workflow_side_effects` | Present |
| `20261128133148` | `v29_2_validate_intake_routing_metadata_at_database_boundary` | Present |

The checked-out repository's canonical `supabase/migrations/` directory still
ends at `20261126000000`. The V23–V29 staging changes are preserved as
timestamped records under `docs/security/`, rather than as a complete
bootstrap-safe canonical migration chain. Do not use the current local
migration directory to initialize a new environment as if it reproduced
staging.

## Current database invariants verified

- `app_private.v26_update_complaint_status` is not executable by `anon`,
  `authenticated`, or `service_role`.
- `staff_update_complaint_status` and
  `v1318_close_verified_order` retain the verified-closure path through the
  private V26 helper.
- `v1318_request_extension`, `v1318_decide_extension`, and
  `v19_extend_deadline` contain the effective-deadline synchronization path.
- The legacy `v1318_start_work` and `v1318_review_proof` entry points remain
  public-to-authenticated wrappers; V29.1 is the recorded compatibility
  canonicalization checkpoint and must remain covered by authenticated QA.
- RLS remains enabled for the private citizen-data and department-work-order
  tables checked in this review.

## Fresh local evidence

- `npm ci` completed with no reported package vulnerabilities.
- `npx vitest run --pool=threads --fileParallelism=false` completed: 51 test
  files, 594 tests.
- `node tests/edge/security-repair.mjs` completed: 7 tests.
- `node --test tests/edge/v30-1-routing-guard.mjs
  tests/edge/complaint-boundaries.mjs` completed: 47 tests.
- `uv run --python 3.12 --with-requirements requirements-qa.txt python -m
  unittest discover tests/v11` completed: 106 tests.

The default local Vitest fork pool timed out while starting one worker after
50 files, despite the affected test passing in isolation. The equivalent
thread-pool run above completed all 594 tests. The host default Python is
3.14, which cannot install the pinned SciPy release as a wheel; the
CI-compatible Python 3.12 run above is the reproducible local result.

## Release gates still open

- The frozen classifier's separate 50-case true three-department gate is
  still a release blocker. The review-only guard must not be presented as a
  classifier-quality fix, and no retraining or promotion was performed.
- The staging-only role/MFA, physical GPS, real binary evidence and
  authenticated screenshot suite requires the ignored QA fixture manifest,
  credentials and photographs. They are deliberately absent from this clone.
- Desktop, tablet, 390px and 320px authenticated screenshots are therefore
  not claimed here.
- Existing Supabase advisor findings, including publicly callable
  authenticated `SECURITY DEFINER` entry points and disabled leaked-password
  protection, require a separately scoped security review before release.
- The staging migration records must be reconstructed as a reviewed,
  bootstrap-safe migration history before any new environment is initialized
  from this repository.

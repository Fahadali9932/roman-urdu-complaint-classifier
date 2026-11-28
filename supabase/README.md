# Reconstructed canonical database migrations (V30.3)

The isolated recovery branch contains a 57-file fresh-bootstrap chain in `supabase/migrations/`. It is based on the successful disposable database replay at commit `d0ff4da` (GitHub Actions run 46158624231). The replay applied every migration, matched 39 relations, 74 application function signatures/permission records and 57 policy metadata records against staging, and passed the guest-claim database assertions.

The staging journal supplied 55 exact SQL statements. Two metadata-only records (V14/V16) were recovered from historical GitHub source and moved before V23, which depends on them. Original journal versions `20261205000000` and `20261206000000` are mapped to fresh-bootstrap versions `20261122111315` and `20261122111316`. All other version identifiers are unchanged from staging. The old 21-file local migration directory is preserved byte-for-byte under `docs/database-recovery/legacy-canonical/`. Source archive and provenance remain under `docs/database-recovery/`.

## Safety

**This chain is for a fresh unlinked database only until linked-history alignment is separately reviewed.** Never run linked reset, push, or migration repair against staging or production. Existing staging already has the recorded changes; replaying them would risk duplicate mutations. No remote history was changed. A fresh replay of the actual canonical paths (not just the archived sources) is required by the dedicated CI workflow. This catalog comparison is not full schema/constraint/function-body parity or real-world authenticated browser QA.

From the repository root, run `node scripts/verify-migration-recovery.mjs` and `node scripts/verify-canonical-migrations.mjs` to check source provenance. For a clean replay, use the disposable GitHub Actions job or initialize an unlinked temporary Supabase workspace and run `node scripts/prepare-recovery-bootstrap.mjs <temporary-directory>`. Do not point the helper at the repository or a linked project. No deployment, paid resources, or classifier promotion are authorized by this checkpoint.

## Work-order scope security follow-up

Migration `20261128151713` is appended to the verified 57-file sequence, giving 58 canonical files. It was applied to staging and passed 15/15 rollback-only assertions. See `docs/security/V30_4_WORK_ORDER_SCOPE.md`. CI replays the 58 files and runs the work-order and synthetic four-role lifecycle assertions.

# V40 production reconciliation checkpoint

Baseline: V39 commit 02bdd7caab43f6e7c5d15987835d61c359618efa, successful Actions run 46183887460.
No database changes, hosting publication, or paid resources.

## Observed production versus staging (read-only checks, 29 November 2026 PKT)

| Inventory | Production | Staging |
|---|---:|---:|
| Recorded migrations | 17 | 59 |
| Public relations (tables/views) | 12 | 37 |
| Public function signatures | 16 | 70 |
| Private storage buckets | 0 | 3 |
| Deployed Edge Functions | 5 | 8 |

Production contains existing users and complaints; preserve them. The staging inventory is a comparison target, not an approved production schema. Of 14 production journal entries with recorded SQL, only one matches the staging recovery manifest MD5 verbatim. Three further production entries have no recorded statements. Therefore version subtraction and wholesale canonical replay are not valid upgrade procedures.

## Required reconciliation

1. Obtain an encrypted local backup of existing production schema and data (including auth/storage metadata as supported), retain securely outside Git, and demonstrate restoration into an unlinked isolated local database. Never put credentials or citizen records in CI or public GitHub.
2. Compare actual restored catalogs with the verified canonical target, including constraints, triggers, indexes, grants, policies, function definitions and storage buckets. Resolve legacy data compatibility before generating ordered forward-only SQL. Keep existing auth identities and complaints.
3. Rehearse upgrade on the restored isolated database; run the 61 rollback-only assertions and V37 priority test. Verify record counts, ownership, role isolation, MFA, private storage, and failure rollback. Rehearse Edge Function deployment, configuration and frozen classifier integrity.
4. Review explicit forward and rollback plans before applying to production. Do not use linked reset, blind db push or migration repair. Do not copy staging users or data.
5. Run V40_PRODUCTION_PREFLIGHT.sql against the upgraded database and compare full catalogs; verify Edge Functions and actual authenticated device flows before public intake.
6. Use the approved Pages build artifact only after backend verification. Git integration currently fails with Cloudflare error 8000011 even though Pages Write is granted. Reinstall the Cloudflare Workers and Pages GitHub App with access to this repository. Direct Upload is an alternative but cannot later switch to native Git integration on the same Pages project, so it was not selected without an explicit deployment-mode decision.

The public site remains unpublished. Academic single/dual-complaint scope does not remove the need for truthful demo labeling and appropriate privacy protections. No production grade security certification is implied by the V39 results.

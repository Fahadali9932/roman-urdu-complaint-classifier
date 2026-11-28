# V30.3/V30.4 database recovery archive

This directory is a source archive, not an executable migration directory. The reconstructed fresh-bootstrap chain is now in `supabase/migrations/`; see `supabase/README.md`.

- 57 staging journal records; 55 exact SQL sources and two metadata-only historical candidates.
- 35 earlier and 18 V23–V29 sources matched independent UTF-8 MD5 comparisons; two V30.4 corrections were compared verbatim.
- The old 21 canonical files and 20 absent/divergent historical candidates remain preserved for provenance.
- Disposable replay at commit d0ff4da, Actions run 46158624231: 57 migrations applied, catalog inventory and function grants matched staging, rollback-only guest-claim tests passed.
- New canonical filenames preserve staging versions except V14/V16, which are placed immediately before V23. Full schema/body comparison and linked-history alignment are still separate tasks.

Run the two inventory verifiers from the repository root. Never replay archives or reset/push/repair a linked database. No production database changes or spending.

Follow-up: journal and canonical inventory now contain 58 records, 56 exact SQL sources and two historical candidates, including the staged work-order authorization correction. The initial 57-file canonical replay passed in Actions run 46158943851. The expanded CI replay must verify all 58 and the additional database QA.

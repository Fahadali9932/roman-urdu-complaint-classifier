# V30.3/V30.4 migration source recovery

This directory is a **source archive, not an executable migration directory**. Never run it against a connected database.

- Staging journal: 57 records, 55 with stored SQL, two metadata-only. All 55 available SQL statements are mapped to repository source: 53 archived files and two pre-existing canonical files (referenced rather than duplicating email-like literals).
- Independent UTF-8 MD5 comparisons: 35 earlier statements and 18 V23–V29 statements matched; both V30.4 statements were additionally compared verbatim with the staging journal.
- The two V14/V16 metadata-only records map to historical source candidates; their actual applied SQL cannot be confirmed from the journal.
- 20 absent or divergent historical source files remain preserved from commit `bea68e05b310e8f59e5dd1e687ddfb5e94f05a8e`. These are candidates, not automatically applicable migrations.
- The active 21 canonical migrations are unchanged. Preserve Git history, determine dependency order, resolve duplicate and backfilled SQL, and replay only in a disposable local Supabase stack. Compare schema, RLS, RPC ACLs, storage policies, and lifecycle regressions before promoting a canonical migration chain. Never use `supabase db reset --linked` or repair remote migration history based on this archive.
- Run `node scripts/verify-migration-recovery.mjs` from the repository root to verify the inventory against checked-out source bytes. It is a file-integrity check, not a database replay.

No production changes or paid resources were used. Full clean bootstrap and full application test execution remain open.

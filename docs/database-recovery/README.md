# V30.3 migration source recovery — checkpoint 1

This directory is an archive for migration reconstruction, **not a migration directory**. Do not run its files against any connected database.

- 18 V23–V29 staging SQL files were exported from the staging migration journal. Each archived blob was read back and its UTF-8 MD5 independently compared against the PostgreSQL journal checksum: 18/18 matched.
- 20 absent or different historical migration files were recovered as original Git blobs from commit `bea68e05b310e8f59e5dd1e687ddfb5e94f05a8e`. They are candidates, not proof of the deployed SQL.
- The staging journal has 55 records; 53 have SQL, two (V14/V16) are metadata-only. This checkpoint covers the 18 recent exact SQL records. Two earlier SQL statements contain email-like literals and have not been exported. No credentials or live database rows are included.
- Preserve the existing 21 canonical migrations and Git history until a disposable local replay proves an ordered candidate. Never run `supabase db reset --linked`, repair remote migration history, or apply this archive to staging/production.
- For fresh bootstrap: compare historical and staging versions, resolve any duplicate/late backfill dependencies, choose one reviewed source per migration, replay in a clean local Supabase stack, verify schema diff, RLS, RPC privileges, storage policies, and lifecycle transaction regressions. Retain a separate staging-history alignment plan; don't assume canonical timestamps equal staging timestamps.

See manifest.json for exact provenance. No database mutation, deploy, classifier change or paid resource was used. No full application test run is claimed by this archive-only checkpoint.

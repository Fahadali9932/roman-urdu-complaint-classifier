# V30.6 explicit data API privileges

The 58-file disposable replay succeeded through migration execution, catalog comparison, guest claim and work-order scope tests, but failed synthetic lifecycle at the MFA check with SQLSTATE 42501 (complaint_issues SELECT privilege absent). Staging had an explicit SELECT grant to authenticated; RLS remained enabled. The previous catalog did not compare relation and column grants.

Migration 20261128152459 explicitly restates existing staging table and column grants, including complaint_issues. No new access was intentionally granted to staging roles: the 28 GRANT statements were generated from existing effective table privileges and explicit column ACLs. Credential columns remain excluded from the column allowlists. This is reproducibility work, not proof that every existing staging grant is independently appropriate. A follow-up catalog comparison must check table/column grants and the lifecycle must pass on a fresh database.

No production mutation, paid resource, retraining or deployment. The legacy raw description access via staff complaint RLS requires a separate privacy audit.

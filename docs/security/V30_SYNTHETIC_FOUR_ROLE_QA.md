# V30 synthetic four-role integration verification

Executed twice on staging, including after V30.4 work-order authorization hardening. 30/30 assertions passed. The test uses synthetic UUIDs and auth user rows, simulated authenticated role/JWT claims, real database RPCs and RLS checks, synthetic GPS inputs and storage metadata only. All fixture data was rolled back. It does not create permanent staging accounts or exercise actual browser authentication, MFA enrollment, real device GPS, storage upload/download bytes, or HTTP concurrency.

Covered: two department intake and issue creation; citizen ownership/foreign citizen isolation; staff AAL2 requirement; department issue and PII boundaries; independent officer assignment and cross-order denial; per-department start, simulated location verification and evidence submission; approval and cross-approval denial; citizen evidence visibility and confirmations; premature and secondary-head closure denial; overall verified closure and exactly one resolution outbox entry; admin visibility; manual review for a three-department request; fixture cleanup.

See `supabase/tests/v30_synthetic_four_role_lifecycle.sql`. The test is included in disposable local replay CI together with 16 guest-claim checks and 15 work-order scope checks. These are database-level results, not a claim of public release readiness.

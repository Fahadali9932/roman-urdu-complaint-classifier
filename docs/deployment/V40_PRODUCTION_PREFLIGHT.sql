-- Read-only release gate. No data rows, secrets or mutation.
-- Run with an authorized administrative read-only connection.
WITH required_relations(name) AS (VALUES
 ('complaint_issues'),('complaint_evidence'),('complaint_geo_points'),
 ('department_work_orders'),('department_work_evidence'),('department_work_feedback'),
 ('officer_profile_details'),('officer_onboarding_otps'),('staff_notifications'),
 ('complaint_notification_outbox'),('department_memberships'),('v23_operational_cases_view')
), required_buckets(id) AS (VALUES
 ('complaint-evidence-private'),('department-work-proof-private'),('staff-profile-photos-private')
), required_functions(name) AS (VALUES
 ('v23_submit_citizen_with_evidence'),('v1318_close_verified_order'),
 ('v1318_citizen_feedback'),('staff_override_complaint_priority')
), checks AS (
 SELECT 'relation' AS kind,name, to_regclass(format('public.%I',name)) IS NOT NULL AS passed FROM required_relations
 UNION ALL
 SELECT 'private_bucket',r.id, EXISTS(SELECT 1 FROM storage.buckets b WHERE b.id=r.id AND b.public IS FALSE) FROM required_buckets r
 UNION ALL
 SELECT 'function',r.name,EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=r.name) FROM required_functions r
 UNION ALL
 SELECT 'rls','all_public_tables',NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity)
)
SELECT kind,name,passed FROM checks ORDER BY passed,kind,name;
-- A passing result is necessary, not sufficient: migration parity,
-- function definitions, grants, auth configuration and runtime tests are separate.

# V35 — Independent hosted-source and release verification
Date: 2026-11-28 PKT. Inspected remote checkpoint: beb044d89e6fe35ce2adca78a6e69335bf22e9ab. This checkpoint supersedes the V34 statement that staging intake is version 4, but not the outstanding classifier and release gates.

## Verified
- GitHub feature branch accessible; 263 commits ahead of main, zero behind at inspection. Main unchanged.
- Supabase staging and production report ACTIVE_HEALTHY. Read-only inspection only; no production or staging mutations.
- Citizen branding: index.html title, root route metadata title and citizen.webmanifest name/short_name are exactly Awaaz-e-Awam. Non-root public pages retain descriptive page-specific titles. No confirmed deployment origin; indexing remains disabled without a configured HTTPS origin.
- Staging submit-classified-complaint is ACTIVE version 5, with applyV30_1RoutingGuard invoked in the entrypoint. The six deployed TypeScript files (entrypoint, v11-engine, privacy-engine, v30_1-routing-guard, sindh-geo, sindh-boundary-data) each exactly match their repository counterparts after CRLF normalization.
- Model artifact was not modified. New comparison of full JSON could not finish because the fetched JSON was incomplete; earlier V34 semantic equality evidence applies to v4 only. Do not assert fresh v5 model parity from this check.
- HOD verification source uses proofForReview and private signed evidence URLs, disables approval when required evidence is not ready, and handles errors. Officer source uses verified officer identity and department scoping, with local-only demo lookup and no first-officer fallback. These are source inspections, not authenticated browser acceptance.
- Eight Edge Functions reported ACTIVE. No direct authenticated HTTP invocation was performed.
- Six RLS-enabled no-policy relations were rechecked: anon and authenticated have no direct SELECT/INSERT/UPDATE/DELETE table privileges. Remaining advisor counts: 6 informational no-policy, 2 anonymous security-definer, 48 authenticated security-definer, 1 leaked-password protection. Do not indiscriminately revoke required RPC grants.
- Reviewed staff_override_complaint_priority definition: AAL2 and active department-head/admin checks present; nonempty search_path and null-input handling warrant targeted regression tests. No SQL mutation made.
- Current checkpoint returned no combined commit statuses and no PR-triggered workflow runs via the queried endpoint. Current CI acceptance remains unverified; absence of runs is not a pass.

## Release disposition
Freeze existing Roman Urdu model; university scope is single complaints plus up to two independent departments. Previous three-department safety gate failed; do not mark it passed or enable unrestricted public intake. Retain review routing and demo-only release posture until verified.

Remaining: current branch build/test/CI; live authenticated four-role and negative authorization testing; real GPS/photo/feedback and responsive screenshots (desktop/tablet/390/320); individual security-definer review, password protection and anonymous rate-limit review; explicit free hosting verification, actual HTTPS URL and controlled release. Production remains untouched. Do not purchase a domain, add a card or use paid services. No fabricated URL or Google indexing claim.

This report records independently observed evidence only. It does not certify release readiness.

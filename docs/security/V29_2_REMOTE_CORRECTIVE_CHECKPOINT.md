# V29.2 / V30 remote corrective checkpoint — 2026-11-28

Branch fix/v29-1-verified-intake-and-qa, draft PR #3. Base V29.1 ccb4ca288cac78ba1259cc7f07c0916f68619050. Production untouched.

## Actual verified evidence
- Staging migration 20261128133148: independent intake metadata guard, 14/14 rollback boundary tests, 26/26 existing dual-department lifecycle regression, 3/3 execute privilege checks; fixtures rolled back. The eleven prior unlinked objects were not deleted. No real browser/physical GPS verification.
- CI run 46150168444 on 6ac7e62: 594/594 frontend (51 files), 106 Python, Edge 7+17, TypeScript, lint, build and frozen artifacts passed. Overall run failed the explicit 50-case classifier gate, not hidden.
- Run004 and Run006 restored exactly from historical Git blobs; SHA256 LF bd3241e91f80780d72f43911c06be1b4d1f6edd67f3f2f3519e41d1dfcfd556d and 165b7c21b1a05f870116b35f93144f98ccce9ff8c821d15c66eac3e4f62b5c4c. No retraining/promotion. All five benchmark configurations reproduced all recorded accuracy, F1, false-extra and missed-department values. Run006 baseline 67.70 exact-set / 83.17 macro F1; Run006+V13.5 63.25 / 77.77. Three-department gate 4/50 correctly withheld with evidence preserved (8%).
- Commit 7f8ad5c: removed live case-demo merging, unauthenticated cached queue fallback, local fake priority success and fire-and-forget bulk update. CI 46150699551 had passed TS, frontend, lint, build and artifact verification at observation. The old approved portals still need visual integration. New read-only adapter and staging-only hosting preflight are source work, not browser verified and not deployed.
- Legacy direct email dispatch retired in source; no private reads or external sends; staging did not have that function deployed. Notification queue unchanged. Real email worker not provisioned.
- No paid features, no deployment, no production mutations. See FREE_HOSTING_RELEASE_GATE.md for handoff.

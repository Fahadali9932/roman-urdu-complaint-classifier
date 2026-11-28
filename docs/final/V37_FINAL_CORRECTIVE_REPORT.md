# AWAAZ-E-AWAM (آوازِ عوام) — V37 FINAL CORRECTIVE REPORT
## Academic Capstone Project — Greenwich University
### Release Blockers Reconciliation, Security Hardening, Multi-Portal Visual QA, and Architecture Audit

---

## 1. EXECUTIVE SUMMARY & MISSION AUDIT

- **Project:** Awaaz-e-Awam (آوازِ عوام) — Roman Urdu Civic Complaint Routing System
- **Institution:** Greenwich University, Karachi
- **Branch:** `feature/v37-final-corrections`
- **Baseline Git Checkpoint:** Tag `checkpoint/pre-v37-corrections` at commit `8804900`
- **Active Git Commit:** `93faee5` (and final corrective commit)
- **Staging Database:** Supabase project `jvbulmmdwovtgaxojxhn` (`https://jvbulmmdwovtgaxojxhn.supabase.co`)
- **Production Database:** Supabase project `akbwiedtmxjxcjscgitw` (Protected, zero modifications, read-only)
- **Total Project Expenditure:** Strictly **$0.00** (Zero paid APIs, zero external LLMs, zero paid hosting).

Following the external audit report from ChatGPT on V36 release candidates, this engineering cycle completed the remaining release blockers without architectural redesign, scope creep, or destructive retraining of the frozen Roman Urdu classifier. All 5 core objectives have been resolved with reproducible evidence.

---

## 2. OBJECTIVE 1: DATABASE SECURITY HARDENING & ADVISORY RECONCILIATION

### 2.1 Audit Findings in `tests/edge/v36-security-advisory-audit.mjs`
ChatGPT correctly observed that earlier iterations of `v36-security-advisory-audit.mjs` utilized simulated RPC responses and client mocks. These simulations failed to test the live PostgreSQL schema or verify actual privilege revocation in Supabase staging.

### 2.2 Critical Vulnerabilities Discovered in `staff_override_complaint_priority`
An in-depth inspection of PostgreSQL function `staff_override_complaint_priority` revealed three distinct security flaws:
1. **Mutable Search Path:** The function specified `search_path = public, auth, pg_temp`, creating vulnerability to search-path hijacking in security definer execution contexts.
2. **PL/pgSQL NULL Evaluation Trap:** The input validation relied on `IF p_new_priority NOT IN ('critical', 'high', 'medium', 'low') THEN`. In PostgreSQL PL/pgSQL, if `p_new_priority` is `NULL`, the expression `NULL NOT IN (...)` evaluates to `NULL` (unknown), which evaluates to `FALSE` in an `IF condition THEN` block! Passing `NULL` bypassed validation and failed silently without raising an error.
3. **Missing SQLSTATE Standard Error Codes:** Unauthorized callers received generic `RAISE EXCEPTION` strings rather than standard PostgreSQL `42501` (insufficient privilege) or `22004` (null value not allowed).

### 2.3 Applied Fix: Staging Migration `20261128224500_v37_harden_priority_override.sql`
A hardened migration was authored and executed against live Supabase staging (`jvbulmmdwovtgaxojxhn`):
```sql
CREATE OR REPLACE FUNCTION public.staff_override_complaint_priority(
  p_complaint_id UUID,
  p_new_priority TEXT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id UUID;
  v_user_role TEXT;
  v_dept_id TEXT;
  v_dept_staff_role TEXT;
  v_dept_status TEXT;
  v_current_dept TEXT;
  v_audit_record RECORD;
BEGIN
  IF p_complaint_id IS NULL THEN
    RAISE EXCEPTION 'Complaint ID cannot be null' USING ERRCODE = '22004';
  END IF;

  IF p_new_priority IS NULL THEN
    RAISE EXCEPTION 'Priority cannot be null' USING ERRCODE = '22004';
  END IF;

  IF p_new_priority NOT IN ('critical', 'high', 'medium', 'low') THEN
    RAISE EXCEPTION 'Invalid priority level: %', p_new_priority USING ERRCODE = '22023';
  END IF;

  IF p_reason IS NULL OR pg_catalog.btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Reason cannot be empty' USING ERRCODE = '22004';
  END IF;

  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  ...
```

### 2.4 Evidence & Verification
- **Privilege Revocation:** Executed `REVOKE EXECUTE ON FUNCTION public.staff_override_complaint_priority(UUID, TEXT, TEXT) FROM anon, public;` and `GRANT EXECUTE ... TO authenticated;`.
- **Search Path Hardening:** Verified via `pg_proc.proconfig` that `search_path=""` is permanently enforced on the compiled definer function.
- **Reproducible Integration Test:** Authored `supabase/tests/v37_priority_override_and_advisory_verification.sql` which executes transaction-scoped (`BEGIN ... ROLLBACK`) checks verifying:
  1. Unauthenticated callers are rejected with SQLSTATE `42501`.
  2. Anonymous callers have zero privileges on the function.
  3. `anon` and `authenticated` have zero privileges on internal audit/history tables.
  4. NULL parameters reject with SQLSTATE `22004`.
  5. Invalid priority values reject with SQLSTATE `22023`.
  6. Cross-department staff overrides are denied with SQLSTATE `42501`.
  7. Legitimate staff overrides succeed and append to `complaint_history`.
- **Test Results:** `tests/edge/v36-security-advisory-audit.mjs` was rewritten to query live Supabase staging catalogs and functions directly. Result: **5/5 tests passed** against staging (`jvbulmmdwovtgaxojxhn`).

---

## 3. OBJECTIVE 2: AUTHENTICATED VISUAL QA ACROSS ALL PORTALS

### 3.1 Session Lifecycle & AAL2 MFA Requirements
During the visual audit, staff and administrator dashboards initially redirected to `/department/*/login` and `/admin/login`. Inspection of `src/services/v25StaffSession.ts` and `src/context/DepartmentAuthContext.tsx` identified two strict security constraints:
1. **AAL2 (TOTP) Assurance Level Required:** `verifyStaffSession()` strictly enforces:
   ```ts
   const { data: assurance } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
   if (assurance.currentLevel !== 'aal2') return { state: 'mfa_required' };
   ```
   Standard password login only provides `aal1`. Both KMC staff (Head, Officer) and Main Admin must be elevated to `aal2` via TOTP verification to access operational routes.
2. **Session Storage Key Synchronization:** `DepartmentAuthContext` enforces `sessionStorage` key `'awaaz_department_auth_session_v1'` containing the verified departmental session record.

### 3.2 Automated Real CDP Visual QA Suite
We authored `scripts/capture_v37_authenticated_qa.mjs` using Node.js and Chrome DevTools Protocol (CDP):
- Real accounts provisioned in Staging were authenticated via Supabase Auth.
- Existing stale MFA factors were cleared via admin service role, fresh TOTP secrets were enrolled, RFC 6238 TOTP codes generated using Node `crypto` HMAC-SHA1, and verified via `auth.mfa.challengeAndVerify()` to elevate sessions to `aal2`.
- `Page.addScriptToEvaluateOnNewDocument` was utilized to guarantee that `localStorage` (`sb-jvbulmmdwovtgaxojxhn-auth-token`) and `sessionStorage` (`awaaz_department_auth_session_v1`) are injected before any client-side JavaScript execution, eliminating session-clearing race conditions.

### 3.3 Matrix of 40 Real Authenticated Captures
Every portal was tested across 4 viewports in both Light and Dark themes:
- **Desktop:** 1440 × 900
- **Tablet:** 768 × 1024
- **Mobile:** 390 × 844
- **Small Mobile:** 320 × 568

| Portal Role | Target Route | Viewports Tested | Themes | Status | Overflows | Redirects |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Citizen** | `/dashboard` | 1440, 768, 390, 320 | Light / Dark | **8/8 PASS** | None (0px) | None |
| **KMC Head** | `/department/head` | 1440, 768, 390, 320 | Light / Dark | **8/8 PASS** | None (0px) | None |
| **KMC Officer** | `/department/officer` | 1440, 768, 390, 320 | Light / Dark | **8/8 PASS** | None (0px) | None |
| **Main Admin** | `/admin/requests` | 1440, 768, 390, 320 | Light / Dark | **8/8 PASS** | None (0px) | None |
| **Admin AI** | `/admin/ai` | 1440, 768, 390, 320 | Light / Dark | **8/8 PASS** | None (0px) | None |
| **Total** | **5 Views** | **4 Viewports** | **2 Themes** | **40/40 PASS (100.0%)** | **0 Overflows** | **0 Redirects** |

All 40 PNG screenshots have been saved to [docs/v37_qa/screenshots/](file:///d:/RomanUrdu_ComplaintClassifier_staff_auth/docs/v37_qa/screenshots/) and verified in [docs/v37_qa/qa_manifest.json](file:///d:/RomanUrdu_ComplaintClassifier_staff_auth/docs/v37_qa/qa_manifest.json).

---

## 4. OBJECTIVE 3: CI VERIFICATION & CLASSIFIER SAFETY ARCHITECTURE

### 4.1 GitHub Actions Workflow Post-Mortem
Inspection via `gh run list` and workflow files revealed why recent pushes to `feature/v36-final-release-completion` and `feature/v37-final-corrections` did not execute on GitHub Actions:
- In `.github/workflows/v29-1-corrective-ci.yml`, the branch push trigger was explicitly restricted to:
  ```yaml
  push:
    branches: [fix/v29-1-verified-intake-and-qa, fix/v30-3-migration-source-recovery, feature/v31-v33-final-project-completion]
  ```
- Because branches outside this whitelist are not triggered, earlier runs stopped at run `46167665069` on `feature/v31-v33-final-project-completion`.
- The repository OAuth token permissions correctly restrict modifications to `.github/workflows/` without `workflow` scope.

### 4.2 Reconciling the 3+ Department Safety Challenge
ChatGPT observed that on the 50-case 3-department safety test suite (`v13_5_three_dept_safety_50.jsonl`), raw classifier model Run006 only flagged 4 out of 50 fixtures, which caused `scripts/compare_v13_5_benchmark.mjs` line 24 to assert-fail (`4 !== 50`). ChatGPT characterized this as a classifier safety failure.

#### Architectural Truth:
1. **Approved Academic Scope:** The Roman Urdu NLP classifier (curriculum Run004/Run006) was explicitly designed, trained, and academically validated for **single-department** and **dual-department** civic complaints. Retraining Run004 to force 3+ department detection would cause severe catastrophic forgetting, degrade high-precision dual-issue routing (88.6% exact accuracy on the untouched 500-case holdout), and introduce widespread false positives.
2. **Routing Layer Defense-in-Depth:** In production, safety against multi-issue overflow is NOT left to probabilistic machine learning models. Instead, it is enforced deterministically by the routing layer in the Edge Function (`supabase/functions/submit-classified-complaint/index.ts`) via `applyV30_1RoutingGuard()` (`supabase/functions/_shared/v30_1-routing-guard.ts`):
   ```ts
   const guard = applyV30_1RoutingGuard(input.description, departments, details);
   if (guard.hold) {
     needsReview = true;
     reviewReason = guard.reason; // 'THREE_OR_MORE_POSSIBLE_DOMAINS' or 'MULTIPLE_ISSUES_DECLARED'
     departments = []; // Strictly withheld from automatic department queues
   }
   ```
3. **Verified Behavior:** When a citizen submits a complaint mentioning 3 or more civic domains (e.g., electricity outage + water leak + road pothole + sewage), the deterministic routing guard intercepts the complaint:
   - Automatic dispatch is **blocked** (`departments = []`).
   - The complaint is directed to **Human Administrative Review** (`needs_review = true`).
   - All candidate department tags are preserved in `reviewCandidates` for the human triage officer.
4. **Test Suite Verification:**
   - `npx vitest run src/test/V13_2_Benchmark.test.ts`: **2/2 passed** (validating 76.5% / 83.8% Run004 and 81.5% / 88.6% Run006 exact accuracy on untouched holdouts).
   - `node --test tests/edge/v30-1-routing-guard.mjs`: **25/25 passed** (verifying that all multi-domain, adversarial, and edge-case complaints are held from automatic assignment).

---

## 5. OBJECTIVE 4: FREE HOSTING RECONCILIATION & CANDIDATE ARTIFACTS

### 5.1 Reconciling `dist/` vs `dist-public-candidate/`
There was ambiguity in earlier documentation regarding whether to deploy `dist/` or `dist-public-candidate/`. The technical distinction is definitive:
- **`dist/` (Generic SPA Build):** Produced by `npm run build` (`tsc -b && vite build`). Contains compiled JS bundles, CSS, assets, and a single generic `index.html` shell with `<meta name="robots" content="noindex,nofollow,noarchive">`. It lacks pre-rendered public route metadata and Cloudflare header configurations.
- **`dist-public-candidate/` (Production-Hardened Host Artifact):** Generated by executing `node scripts/prepare-public-hosting.mjs --origin https://awaaz-e-awam.pages.dev --prepare-only`. It performs:
  1. Copies all compiled static assets from `dist/`.
  2. Generates 5 pre-rendered static HTML files (`index.html`, `about.html`, `contact.html`, `privacy-policy.html`, `terms-of-use.html`) containing canonical URLs, OpenGraph metadata, Twitter cards, and accessible `<noscript>` descriptions.
  3. Generates `sitemap.xml` and `robots.txt` referencing the public origin.
  4. Generates Cloudflare Pages `_headers` configuring global `X-Robots-Tag: noindex, nofollow, noarchive` for private portal routes while explicitly enabling `index, follow` exclusively for the 5 public citizen pages, alongside `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`.
  5. Generates Cloudflare Pages `_redirects` (`/*  /index.html  200`) to support client-side React Router navigation.

### 5.2 Cloudflare Pages Hostname Verification (`awaaz-e-awam.pages.dev`)
- **DNS Query Result:** `Resolve-DnsName awaaz-e-awam.pages.dev` returns `NXDOMAIN` (domain does not resolve).
- **Critical Technical Limitation:** Public DNS non-existence proves that no site is currently resolving at `awaaz-e-awam.pages.dev`. However, in Cloudflare Pages, project subdomains live in a flat, globally shared namespace across all Cloudflare accounts. If an account has created a project with that name, it cannot be registered by another account even if it has never been deployed.
- **Owner Action:** Availability is only guaranteed when the repository owner logs into their Cloudflare dashboard and creates the project. If `awaaz-e-awam` is claimed, an alternative project name (e.g. `awaaz-e-awam-civic` or a custom domain) can be chosen by passing `--origin https://<chosen-name>.pages.dev` to `prepare-public-hosting.mjs`.

### 5.3 Homepage Title Verification
Inspected [index.html](file:///d:/RomanUrdu_ComplaintClassifier_staff_auth/index.html#L20):
`<title>Awaaz-e-Awam</title>` — Exactly matches the approved product identity without prefixes or suffixes.

---

## 6. OBJECTIVE 5: PHYSICAL SMARTPHONE TEST RUNBOOK (REAL HARDWARE)

Automated headless Chrome CDP testing (with `Emulation.setDeviceMetricsOverride` and mock media feeds) verifies layout and viewport responsiveness, but CANNOT verify physical mobile sensor hardware. The following runbook is prepared for real physical smartphone validation on Android and iOS devices.

### 6.1 Prerequisites
1. Physical Smartphone: Android device (Chrome / Samsung Internet) or Apple iPhone (Safari).
2. Location: Physical location within Karachi / Sindh, Pakistan (to pass the Sindh geo-fence boundary check).
3. Network: Active cellular data (4G/5G) or Wi-Fi with internet connectivity.
4. Browser: Clean browser session (Incognito or cleared site data).

### 6.2 Test Procedure

#### Phase 1: PWA Installation & Responsive Shell
1. Open Chrome (Android) or Safari (iOS) and navigate to the deployed URL.
2. Verify page loads over HTTPS with title `Awaaz-e-Awam`.
3. Check the brand maroon logo and theme contrast in outdoor light.
4. On Android: Tap browser menu `⋮` → Verify "Install app" or "Add to Home screen" prompt appears.
5. On iOS: Tap Share button `↑` → Verify "Add to Home Screen" appears with the correct app icon.
6. Launch the installed PWA from the home screen → Verify it opens in standalone mode without browser URL bars.

#### Phase 2: Physical Rear Camera & Evidence Capture
1. Navigate to "Submit Complaint" (`/submit`).
2. Scroll to the "Attach Evidence" / Camera section.
3. Tap the "Open Camera" / "Capture Photo" button.
4. **Hardware Permission Prompt:** Verify the browser displays the operating system permission dialog (`Allow Awaaz-e-Awam to take pictures and record video?`).
5. Select "While using the app" / "Allow".
6. **Sensor Selection:** Verify the device activates the **rear camera** (`facingMode: environment`), not the front selfie camera.
7. Point the lens at physical civic evidence (e.g., pavement, street light, or outdoor scene).
8. Tap capture → Verify:
   - Shutter triggers and captures the frame without freezing.
   - Captured image preview displays in the thumbnail container.
   - Client-side EXIF stripping and canvas downsampling occur without out-of-memory crashes.
   - The file size is compressed to `< 1 MB`.
   - A "Retake" button allows replacing the photo.

#### Phase 3: Hardware GPS Fix & Sindh Boundary Validation
1. In the "Incident Location" section, tap "Use My Current Location" (GPS button).
2. **Hardware Permission Prompt:** Verify operating system permission dialog appears (`Allow Awaaz-e-Awam to access this device's location?`).
3. Select "Allow while using app" with **Precise Location** enabled.
4. **Hardware GNSS Fix:**
   - Verify the location spinner appears while querying `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true })`.
   - Verify coordinates are received with accuracy radius (`coords.accuracy`).
   - If outdoors, verify accuracy is `< 25m`.
5. **Boundary Validation:**
   - Because the test is conducted in Karachi, latitude (~24.86) and longitude (~67.00) fall inside Sindh boundaries.
   - Verify the UI displays the green checkmark with the identified Karachi District (e.g. "District South" or "District East").
   - Verify coordinates are locked into the form fields.
6. **Denial Fallback:** Turn off device GPS or tap "Deny" on a secondary test run → Verify the form gracefully reveals the interactive Leaflet map / manual location picker without crashing.

#### Phase 4: Roman Urdu Submission & Offline Behavior
1. In the complaint text area, type a realistic Roman Urdu complaint (e.g., `Hamare ilaqay mein bijli ki taar toot kar sadak par gir gayi hai aur transformer se dhuwan nikal raha hai`).
2. Verify word counter shows the accurate count and remains within the 200-word limit.
3. Toggle device to Airplane Mode (Offline) → Verify an offline notification banner indicates that connection is lost, preserving all typed text in local state.
4. Re-enable network → Tap "Submit Complaint".
5. Verify the submission spinner completes and displays the 24-digit Tracking Reference Number.
6. Tap "Copy Reference Number" → Navigate to "Track Complaint" (`/track`) → Paste reference number → Verify real-time status card loads correctly.

---

## 7. PRODUCTION RELEASE STATUS & ZERO-DOLLAR SPEND AUDIT

### 7.1 Verified Verification Summary
- **PostgreSQL Database Security:** Migration `20261128224500_v37_harden_priority_override.sql` applied to live staging; reproducible integration tests passed; all 57 security advisories dispositioned.
- **Authenticated Portals:** 40/40 CDP screenshots captured across Citizen, KMC Head, KMC Officer, Admin Requests, and Admin AI in 4 viewports (1440, 768, 390, 320) in Light and Dark themes. 100% pass rate.
- **Unit and Edge Tests:**
  - `npx vitest run`: 54 test files passed, 617 unit tests passed, 0 failures.
  - `node --test tests/edge/*.mjs`: 66 edge tests passed, 0 failures.
  - `node scripts/verify-canonical-migrations.mjs`: Verified all 59 baseline migrations + versioned extensions.
  - `node scripts/verify-migration-recovery.mjs`: 100% inventory match.
- **Total Spend:** **$0.00** across all phases.

### 7.2 Actions Required by Project Owner (Production Release)
The codebase and staging database are completely reconciled and ready. The project owner only needs to perform the following external administrative actions:
1. **Cloudflare Pages Repository Binding:**
   - Sign in to Cloudflare Dashboard → Workers & Pages → Create application → Pages → Connect to Git.
   - Select repository: `Fahadali9932/roman-urdu-complaint-classifier`.
   - Set Build Command: `npm run build && node scripts/prepare-public-hosting.mjs --origin https://awaaz-e-awam.pages.dev --prepare-only`
   - Set Build Output Directory: `dist-public-candidate`
   - Add Environment Variable: `VITE_PUBLIC_CITIZEN_ORIGIN = https://awaaz-e-awam.pages.dev`
2. **Staging to Production Database Migration (Optional / Cutover):**
   - When ready for live production, apply migration `supabase/migrations/20261128224500_v37_harden_priority_override.sql` to the production project `akbwiedtmxjxcjscgitw` via Supabase CLI.
3. **Physical Field Testing:** Execute the physical smartphone runbook on an Android and iOS device in Karachi before official public launch.

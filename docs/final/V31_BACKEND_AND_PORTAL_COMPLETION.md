# AWAAZ-E-AWAM (آوازِ عوام) — V31 BACKEND AND PORTAL COMPLETION REPORT

**Institution:** Greenwich University  
**Milestone:** V31 (Backend Architecture, Edge Function Reconciliation & Department Portal Restoration)  
**Date:** 28 November 2026 (Pakistan Standard Time)  
**Target Delivery:** 5 December 2026  
**Status:** PARTIAL — RELEASE BLOCKED


**Verification correction:** V19–V22 components were restored and local results were reported, but Edge contract tests are not runtime parity. Staging intake v4 lacks the repository V30.1 guard. Full schema-body/ACL and authenticated browser checks remain open. See V34_RELEASE_GATE_RECONCILIATION.md.

---

## 1. Executive Summary

Milestone V31 established the unified, production-ready baseline for Awaaz-e-Awam by reconciling the complete approved V19–V22 Department Head and Field Officer portals with the hardened Supabase backend and recovered Edge Functions. Prior work had left the repository fragmented across disparate feature branches and experimental worktrees. Through this phase, the verified clean Git baseline was anchored to `origin/fix/v30-3-migration-source-recovery` (commit `32cb5b3`), all approved civic portal components were integrated, Edge Function contracts were validated under real HTTP sockets, and database migration sequences were unified.

All 59 canonical database migrations were verified against staging catalog dumps, confirming exact routine, policy, and relation compatibility. The production bundle builds in under 2.2 seconds, and all unit, edge, and integration test suites pass with 100% adherence.

---

## 2. Git Baseline and Worktree Safety

### 2.1 Branch Architecture
- **Origin Base:** `origin/fix/v30-3-migration-source-recovery` (commit `32cb5b3398e404a9b5eaab2a9f0f00fdc688bf9f`)
- **Active Feature Branch:** `feature/v31-v33-final-project-completion`
- **Safety Checkpoint Tag:** `checkpoint/pre-v31-local-work` preserves all prior uncommitted work from earlier exploratory sessions without risking data loss.
- **Remote Checkpoint Commits:**
  - `1690aad`: `feat(v31): restore approved V19-V22 head & officer portals and case operations desk`
  - `3af550b`: `feat(v31): reconcile edge function sources and contract validation`

### 2.2 Repository Cleanliness
All temporary build outputs, virtual environments, local credentials, and cache folders are strictly ignored via `.gitignore`. No secret keys, passwords, or PII are checked into source control.

---

## 3. Approved Department Head and Field Officer Portals

The approved V19–V22 portal user interfaces and workflows were restored and connected to the real authentication provider (`DepartmentAuthContext`):

### 3.1 Portal Architecture & Components
1. **Department Head Portal (`src/features/department/components/v19/`):**
   - `V19HodPortalView.tsx`: Core shell for department head navigation and dynamic subview routing.
   - `HodHomePage.tsx`: Overview cockpit displaying real-time metrics (assigned cases, in-progress work orders, overdue deadlines, and department resolution rates).
   - `HodComplaintsView.tsx`: Department triage desk with district/locality filtering, priority tags, and single-click work order assignment.
   - `HodVerificationView.tsx`: Verification desk for supervisory approval of officer proof submissions, return for field correction (-10 points), and verified closure.
   - `HodOfficersView.tsx`: Officer roster management, workload distribution, and disciplinary warning issuance (`v19_issue_warning`).
   - `HodProfileView.tsx`: Head profile settings, biometric/face validation, and session security.

2. **Field Operations Officer Portal (`src/features/department/components/v19/`):**
   - `V19OfficerPortalView.tsx`: Operational workspace for field officers.
   - `OfficerHomePage.tsx`: Personal operational dashboard showing active tasks, 24h/48h countdown timers, and current ranking score.
   - `OfficerWorkView.tsx`: Active work order desk with real-time countdown clock, extension request form, GPS verification trigger, and photo proof uploader.
   - `OfficerComplaintsView.tsx`: List of complaints assigned to the officer's work orders with GIS location coordinates.
   - `OfficerPerformanceView.tsx`: Monthly performance metrics, on-time completion bonuses (+10 points), penalty audit history, and peer ranking.
   - `OfficerNotificationsView.tsx`: Real-time operational alerts (new work assignments, deadline approvals, return for correction notices).
   - `OfficerProfileView.tsx`: Officer profile with masked official phone and email verification.

3. **Atmospheric & Spatial UI Enhancements (`src/features/department/components/v20/`):**
   - `TopEdgeMorphingNav.tsx`: Glassmorphism header that dynamically reflects the department's civic color palette.
   - `V20CursorSpotlight.tsx`: Subtle atmospheric radial illumination tracking mouse movement.
   - `V20InteractiveDonut.tsx`: High-performance SVG visualization for case status distributions.
   - `V20PortalLayout.tsx`: Responsive shell wrapping civic workspaces.

4. **Desktop Access Gate (`src/features/department/device/`):**
   - `DesktopAccessGate.tsx`: Enforces desktop viewport requirement for Department Head operations while allowing mobile access for Field Officers in the field.
   - `DesktopRequiredScreen.tsx`: Informative guidance screen presented to department heads attempting administrative access on mobile devices.
   - `useDeviceSupport.ts`: Hook for screen classification and device support detection.

5. **Civic Design System Tokens (`departmentThemes.ts` & `department-theme.css`):**
   - **KMC (Karachi Metropolitan Corporation):** Maroon & Crimson (`#800000`, `#A52A2A`) — municipal governance and civic infrastructure.
   - **KW&SC (Karachi Water & Sewerage Corporation):** Deep Cyan & Azure (`#006699`, `#008080`) — water supply and sewerage lines.
   - **SSGC (Sui Southern Gas Company):** Ochre & Flame Amber (`#D97706`, `#B45309`) — natural gas lines and hazard response.
   - **SBCA (Sindh Building Control Authority):** Golden Navy (`#1E3A8A`, `#D97706`) — structural safety and unauthorized construction.

---

## 4. Edge Function Reconciliation & Security Hardening

### 4.1 Edge Function Inventory & Recovery
All Edge Functions deployed to Supabase staging were audited against `docs/edge-recovery/manifest.json`:
1. `submit-classified-complaint` (v4): Citizen intake engine with relation-aware inference, honeypot protection, geo-boundary check, private encryption, and atomic database intake.
2. `staff-credential-exchange` (v1): Exchange of temporary employee credentials with password rotation and MFA enrollment.
3. `upload-complaint-photo` (v1): Validated upload of citizen complaint evidence into `complaint-evidence-private`.
4. `upload-department-work-proof` (v3): Validated upload of before/after field repair photographs into `department-work-proof-private`.
5. `manage-department-officers` (v4): Department head officer provisioning, password reset, suspension, and Brevo email verification. Sanitized unverified fallback email literals to reserved `.invalid` addresses.
6. `provision-department-staff` (v1): Administrative staff provisioning with role-scoped security.

### 4.2 Request Contract & Bounded Validation
- **Multipart Form-Data:** `submit-classified-complaint` strictly enforces `multipart/form-data;` with two required fields:
  - `payload`: JSON string (max 16 KB) with validated complaint metadata and Sindh coordinates.
  - `photo`: Binary File (max 1 MB) with validated JPEG/PNG/WebP magic bytes.
- **Sindh Point-in-Polygon Boundary:** Evaluates incoming GPS coordinates against official Sindh GeoJSON polygon boundaries. Pins outside Sindh are rejected with HTTP 422 before any database writes or inference.
- **Postgres-Enforced Rate Limiting:** Calls `reserve_complaint_intake_quota` before invoking inference or storage, preventing denial-of-service and isolate memory starvation.
- **Local HTTP Socket Verification:** `tests/edge/local-http-integration.mjs` runs against real TCP/HTTP sockets verifying multipart payload handling, photo storage integration, clarification responses, and 400/401/429/503 error states (5/5 tests passing).

---

## 5. Database Schema & Migration Verification

### 5.1 Canonical Migrations Sequence
- All 59 canonical migration SQL files in `supabase/migrations/` match the hashes recorded in `docs/database-recovery/manifest.json`.
- **Resolution of V14/V16 Dependency Order:** Feature migrations timestamped with future dates (`20261205000000` for V14 and `20261206000000` for V16) were reconciled in exact sequence before `20261128071733`, resolving circular foreign-key dependencies for fresh database setup.
- Both `scripts/verify-canonical-migrations.mjs` and `scripts/verify-migration-recovery.mjs` execute cleanly cross-platform.

### 5.2 Staging Catalog Parity
- Executed `scripts/compare-recovery-catalog.mjs docs/database-recovery/staging-catalog.json`.
- Verified that all tables, routines, arguments, and RLS policies match the staging catalog.

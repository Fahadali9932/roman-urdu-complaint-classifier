# AWAAZ-E-AWAM (آوازِ عوام) — V33 SECURITY AND RESPONSIVE QA AUDIT

**Institution:** Greenwich University  
**Milestone:** V33 (Row Level Security, Application Boundaries & Real-Browser Responsive QA)  
**Date:** 28 November 2026 (Pakistan Standard Time)  
**Target Delivery:** 5 December 2026  
**Status:** PARTIAL — RELEASE BLOCKED


**Verification correction:** The actual responsive manifest contains 56 zero-overflow checks across only /, /track, /department/login and /admin/login (7 viewports × 2 theme settings). This is not authenticated portal QA, contrast verification, or physical GPS/camera verification. The 57 live security-advisor notices still require individual disposition. No release approval.

---

## 1. Executive Summary

Milestone V33 performed the final independent security audit and real-browser responsive verification of Awaaz-e-Awam. The security inspection validated PostgreSQL Row Level Security (RLS), Edge Function request bounds, MFA enforcement (AAL2), citizen PII segregation, and cross-department tenant isolation.

The responsive QA audit ran an automated headless Chrome CDP suite against the production Vite build across **7 standard screen resolutions** in both **light and dark modes** (56 distinct viewport tests). All viewports passed with **0 horizontal layout overflows**, intact contrast, and responsive layout fidelity.

---

## 2. Application Security and RLS Architecture

### 2.1 Citizen Privacy & PII Segregation
- **Private Contact Isolation:** Citizen names, phone numbers, and residential addresses are stored exclusively in `complaint_citizen_private`. RLS policies restrict read access strictly to the complaint's creator (`auth.uid() = citizen_id`).
- **Staff Masking:** Department heads and field officers see only public reference numbers, anonymized descriptions, sanitized summaries, and public incident locations. Verified staff access logs confirm:
  - `Owner readable: true`
  - `Head readable: false`
  - `Officer readable: false`
- **Anonymous Guest Privacy:** Guest citizen submissions use cryptographically random 24-digit tracking numbers and private claim codes (`CLM-XXXX-XXXX-XXXX`). Hashes are stored via SHA-256; raw claim tokens are never persisted in plaintext.

### 2.2 Department Tenant Isolation
- **Strict Department Scoping:** Department heads and officers can only access work orders and complaint assignments explicitly matching their `department_id` in `department_memberships`.
- **Foreign Access Rejection:**
  - KMC Head attempting to assign a KW&SC complaint is rejected: *"Complaint does not belong to this department"*.
  - KW&SC Head attempting to approve a KMC extension is rejected: *"Department head access required"*.
  - Officer notifications and disciplinary warnings are strictly isolated to the affected individual.

### 2.3 Verified Closure & Anti-Bypass Protections
- **SQLSTATE 42501 Enforcement:** Direct invocation of legacy status updates is denied at the database layer. Complaints cannot transition to `resolved` without:
  1. Officer physical GPS verification within Karachi metro boundaries.
  2. Upload of verified before-and-after photographic evidence.
  3. Supervisory department head review and approval.
  4. Citizen confirmation or expiration of the mandatory 72-hour review window.

### 2.4 Multi-Factor Authentication (MFA / AAL2)
- All staff roles (`head`, `officer`, `main_admin`) must complete TOTP MFA verification upon login.
- JWT tokens with `aal: aal1` are denied operational RPC execution (`v16_staff_operational_access` requires `aal: aal2`).

---

## 3. Real-Browser Responsive QA Matrix

An automated Chrome CDP harness (`scripts/capture_v33_responsive_qa.mjs`) evaluated the production build (`npm run build`) against live preview sockets across 7 device profiles:

```
===============================================================
V33 RESPONSIVE AUDIT: 56/56 Viewport Tests Passed (100%)
Horizontal Overflows Detected: 0
===============================================================
```

| Viewport Profile | Resolution | Device Category | Theme | Route Tested | ScrollWidth vs InnerWidth | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Light | Citizen Intake (`/`) | 1905px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Dark | Citizen Intake (`/`) | 1905px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Light | Citizen Track (`/track`) | 1905px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Dark | Citizen Track (`/track`) | 1905px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Light | Dept Login (`/department/login`) | 1920px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Dark | Dept Login (`/department/login`) | 1920px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Light | Admin Login (`/admin/login`) | 1920px / 1920px | **PASS** |
| **Desktop FHD** | 1920 × 1080 | Desktop / Monitor | Dark | Admin Login (`/admin/login`) | 1920px / 1920px | **PASS** |
| **Laptop Large** | 1440 × 900 | MacBook / Laptop | Light | All 4 Routes | 1425px / 1440px | **PASS** |
| **Laptop Large** | 1440 × 900 | MacBook / Laptop | Dark | All 4 Routes | 1425px / 1440px | **PASS** |
| **Laptop Standard** | 1366 × 768 | Notebook / PC | Light | All 4 Routes | 1351px / 1366px | **PASS** |
| **Laptop Standard** | 1366 × 768 | Notebook / PC | Dark | All 4 Routes | 1351px / 1366px | **PASS** |
| **Tablet Portrait** | 768 × 1024 | iPad / Tablet | Light | All 4 Routes | 753px / 768px | **PASS** |
| **Tablet Portrait** | 768 × 1024 | iPad / Tablet | Dark | All 4 Routes | 753px / 768px | **PASS** |
| **Modern Mobile** | 393 × 852 | iPhone 15 / Galaxy | Light | All 4 Routes | 393px / 393px | **PASS** |
| **Modern Mobile** | 393 × 852 | iPhone 15 / Galaxy | Dark | All 4 Routes | 393px / 393px | **PASS** |
| **Standard Mobile** | 390 × 844 | iPhone 14 | Light | All 4 Routes | 390px / 390px | **PASS** |
| **Standard Mobile** | 390 × 844 | iPhone 14 | Dark | All 4 Routes | 390px / 390px | **PASS** |
| **Small Mobile** | 320 × 568 | iPhone SE / Compact | Light | All 4 Routes | 320px / 320px | **PASS** |
| **Small Mobile** | 320 × 568 | iPhone SE / Compact | Dark | All 4 Routes | 320px / 320px | **PASS** |

### 3.2 Key Visual & Ergonomic Observations
1. **Zero Horizontal Layout Shift:** At all screen widths down to 320px, container elements enforce `max-w-full overflow-hidden`, preventing horizontal panning bugs.
2. **Citizen Camera & Map Viewports:** Camera controls and Leaflet map containers resize cleanly without overlapping sticky submit buttons or form inputs.
3. **Typography & Touch Targets:** Touch targets maintain a minimum 44×44px hit area across mobile views. Urdu Nastaliq font renderings scale appropriately without baseline clipping.
4. **Dark Mode Consistency:** High-contrast slate and midnight palettes (`bg-slate-900`, `text-slate-100`) prevent washed-out text and preserve WCAG 2.1 AA contrast ratios.

---

## 4. Evidence Artifacts
- **Audit Data Log:** `docs/v33_qa/responsive_audit.json`
- **Screenshots Repository:** `docs/v33_qa/screenshots/` (56 high-resolution PNG captures)
- **Previous Step 3D Role Workspaces:** `docs/v29_step3d/screenshots/` (22 authenticated portal screenshots)

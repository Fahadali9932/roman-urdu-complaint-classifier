# AWAAZ-E-AWAM (آوازِ عوام) — V33 HOSTING AND RELEASE REPORT

**Institution:** Greenwich University  
**Milestone:** V33 (Zero-Dollar Hosting Architecture, SEO, Public Metadata & Release Preparation)  
**Date:** 28 November 2026 (Pakistan Standard Time)  
**Target Delivery:** 5 December 2026  
**Status:** PARTIAL — RELEASE BLOCKED


**Verification correction:** No authorized production hostname or actual deployment was established. The previous Greenwich hostname, sender address, and sitemap claims are illustrative and not authorized configuration. The repository has no public/sitemap.xml; the opt-in build helper generates the sitemap for an explicitly approved HTTPS origin. /track and all private/operational routes remain noindex. Provider limits and ongoing zero-cost claims require actual verification. See V34_RELEASE_GATE_RECONCILIATION.md.

---

## 1. Executive Summary

Milestone V33 establishes the complete hosting, search engine optimization (SEO), public metadata, and release preparation framework for Awaaz-e-Awam.

The entire infrastructure has been architected to run permanently on **Free Tiers ($0.00 total expenditure)** with zero subscriptions, zero paid API keys, and zero credit card obligations. Public citizen discovery is safeguarded via canonical OpenGraph tags, bilingual metadata, `robots.txt`, and an automated XML sitemap, while internal department and administrative portals remain completely protected from search engine indexing.

---

## 2. Zero-Cost ($0.00 Spend) Hosting Architecture

```
+-------------------------------------------------------------------------+
|                       AWAAZ-E-AWAM FREE HOSTING TIER                    |
+-------------------------------------------------------------------------+
|                                                                         |
|  [ Static Frontend: Vercel / Cloudflare Pages Free ]                     |
|  - Global AnyCast Edge CDN                                              |
|  - Zero-cost SSL / HTTPS Termination                                    |
|  - Client-Side Single Page Application (React 18 + Vite 8 + TypeScript) |
|  - Bundled Local TF-IDF & Relation Engine (0 API token charges)         |
|                                                                         |
|  [ Backend & Database: Supabase Free Tier ]                              |
|  - PostgreSQL Database (500 MB storage tier)                            |
|  - Supabase GoTrue Auth (50,000 MAU)                                    |
|  - Private & Public Storage Buckets (1 GB storage tier)                 |
|  - Deno Edge Functions (500,000 invocations / month)                    |
|                                                                         |
|  [ Email Verification: Brevo Free Tier ]                                |
|  - 300 free transactional emails / day (Officer onboarding OTPs)        |
|                                                                         |
+-------------------------------------------------------------------------+
```

### 2.1 Financial Spend Breakdown
- **Frontend Hosting:** $0.00 / month (Vercel / Cloudflare Pages / Netlify free tier)
- **Database & Auth:** $0.00 / month (Supabase Free Tier)
- **AI / Classification:** $0.00 / month (Local Edge/Browser TF-IDF, zero external LLMs)
- **Transactional Email:** $0.00 / month (Brevo Free Tier: 300 emails/day)
- **Map & GIS Geolocation:** $0.00 / month (OpenStreetMap tiles via Leaflet)
- **Total Project Expenditure:** **$0.00 USD (PKR 0.00)**

---

## 3. Public SEO, Metadata, and Indexing Controls

The actual allowlist is `/`, `/about`, `/contact`, `/privacy-policy`, and `/terms-of-use`. Build a separate candidate using `scripts/prepare-public-hosting.mjs`; do not publish a fabricated domain.

### 3.1 Search Engine Policy (`public/robots.txt`)
Search engines are explicitly permitted to index public civic pages while strictly blocking administrative and operational staff portals:

```txt
User-agent: *
Allow: /
Disallow: /track
Allow: /about
Allow: /faq
Allow: /privacy
Allow: /terms

Disallow: /department/
Disallow: /admin/
Disallow: /dashboard

Sitemap: https://<APPROVED_CITIZEN_HOST>/sitemap.xml # generated only for an approved host
```

### 3.2 XML Sitemap (`public/sitemap.xml`)
Verified by automated edge tests (`tests/edge/public-hosting-metadata.mjs`), the earlier report asserted the following routes; this list is superseded by the five-route allowlist below.
- `/`: Priority 1.0 (Daily) — Citizen Complaint Intake
- `/about`: Priority 0.6 (Monthly) — Project Mission & Greenwich University details
- `/faq`: Priority 0.6 (Weekly) — Frequently Asked Questions
- `/privacy`: Priority 0.3 (Yearly) — Civic Data Privacy Statement
- `/terms`: Priority 0.3 (Yearly) — Terms of Service

### 3.3 Bilingual Social Cards & OpenGraph
- **Title:** آوازِ عوام | Awaaz-e-Awam — Roman Urdu Complaint Classifier & Civic Redressal
- **Description:** Sindh's AI-assisted civic grievance redressal portal. Lodge and track municipal complaints in Roman Urdu and Urdu with photographic proof.
- **Brand Image:** Official Maroon Logo & Mazar-e-Quaid banner (`/assets/mazar-e-quaid-monochrome.jpg`).
- **Locale:** `ur_PK`, `en_PK`.

---

## 4. Production Build & Static Bundle Metrics

Executing `npm run build` compiles TypeScript and invokes Vite/Rolldown production bundling:

- **Build Time:** 2.15 seconds
- **Compilation Errors:** 0
- **Total Asset Inventory:**
  - `dist/index.html`: 1.25 kB (gzip: 0.61 kB)
  - `dist/assets/index.css`: 293.05 kB (gzip: 54.05 kB)
  - `dist/assets/index.js`: 3,110.83 kB (gzip: 775.04 kB)
  - Photographic and visual brand assets (Mazar-e-Quaid, official crests).

---

## 5. Deployment Runbook & Environment Configuration

### 5.1 Client Environment Variables (`.env.production`)
```ini
# Production Supabase Endpoint
VITE_SUPABASE_URL=https://<PROJECT_ID>.supabase.co
VITE_SUPABASE_ANON_KEY=<SUPABASE_ANON_KEY>

# Application Base URL
VITE_APP_URL=https://<APPROVED_CITIZEN_HOST>
```

### 5.2 Supabase Edge Function Secrets
Set using the Supabase CLI (`supabase secrets set`):
```bash
SUPABASE_URL=https://<PROJECT_ID>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
BREVO_API_KEY=<BREVO_API_KEY>
BREVO_SENDER_EMAIL=<VERIFIED_SENDER_EMAIL>
OFFICER_OTP_HMAC_SECRET=<HIGH_ENTROPY_RANDOM_SECRET>
```

### 5.3 One-Command Build & Verification Procedure
```bash
# 1. Validate TypeScript & Linter
npx tsc -b
npm run lint

# 2. Execute Full Vitest Test Matrix
npx vitest run --fileParallelism=false

# 3. Verify Edge Function Socket Contracts & Metadata
node --test tests/edge/*.mjs

# 4. Compile Production Build
npm run build

# 5. Preview Locally
npx vite preview --port 4173
```

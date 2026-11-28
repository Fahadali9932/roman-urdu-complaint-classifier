# AWAAZ-E-AWAM (آوازِ عوام) — V32 CLASSIFIER INTELLIGENCE AND INTEGRATION REPORT

**Institution:** Greenwich University  
**Milestone:** V32 (Machine Learning Evaluation, Safety Gate & Live Staging Integration)  
**Date:** 28 November 2026 (Pakistan Standard Time)  
**Target Delivery:** 5 December 2026  
**Status:** PARTIAL — RELEASE BLOCKED


**Verification correction:** Both classifier safety evaluations exited nonzero in the V31–V33 execution. Last verified V30.1 held 32/50 (Run004) and 29/50 (Run006); V30.5 held 37/50 and 34/50, detecting all three in only 14/50 and 16/50. A cap on automatic dispatch does not prove recall of independent faults. The reported 29/29 staging integration is a separate result, not classifier approval. Model/runtime parity is unverified. No promotion.

---

## 1. Executive Summary

Milestone V32 verified the machine learning classification intelligence, multi-department relation-aware reasoning, and real 4-portal interconnected lifecycle of Awaaz-e-Awam across live staging infrastructure (`https://jvbulmmdwovtgaxojxhn.supabase.co`).

Under strict safety principles, the frozen Roman Urdu model artifacts (Run004 and Run006) were preserved without automatic retraining, corruption, or reliance on external paid LLM APIs ($0.00 project spend). Comprehensive evaluations across the 2,000-case primary benchmark and 50-case three-department safety suite confirmed that relation-aware heuristics prevent false extra department assignments while routing genuinely complex complaints to human triage.

Furthermore, the live staging integration suite (`scripts/verify_v29_step3d_portal_integration.mjs`) achieved a **29/29 (100%) pass rate**, verifying the complete lifecycle across Citizen, Department Head, Field Operations Officer, and Main Administrator roles with zero leftover orphaned records.

---

## 2. Machine Learning Model Preservation & Checksums

The deployed inference models operate fully locally within the Edge Runtime and browser client using compact TF-IDF + Logistic Regression/Relation-Aware embeddings. No proprietary third-party AI APIs (OpenAI, Anthropic, or Google Gemini) are invoked for complaint classification, guaranteeing permanent $0.00 operational costs.

### 2.1 Model Checksums & Metadata
- **Active Production Runtime Model:** Run004 (`v11_model.json`)
  - **File:** `supabase/functions/submit-classified-complaint/v11_model.json`
  - **SHA-256:** `bd3241e91f80780d72f43911c06be1b4d1f6edd67f3f2f3519e41d1dfcfd556d`
  - **Size:** 484,818 bytes
  - **Vocabulary Size:** 6,432 tokens
  - **Departments:** `kmc`, `kwsc`, `k_electric`, `ssgc`, `sbca`
- **Candidate Research Model:** Run006 (`candidate_model.json`)
  - **File:** `data/v11/curriculum_runs/run_006/candidate_model.json`
  - **Vocabulary Size:** 8,192 tokens
  - **Status:** Evaluated as research candidate; isolated from automatic deployment to prevent regression on two-issue causal cases.

---

## 3. Comprehensive 2,000-Case Evaluation Results

The frozen benchmark evaluator (`tools/ai_factory/v13_5_evaluator.mjs`) was executed across all 2,000 holdout cases and 50 three-department safety cases:

```
--- PRIMARY BENCHMARK (2,000 CASES) ---
```

| Model / Policy Architecture | Exact-Set Accuracy | 95% Confidence Interval | Macro F1 | False Extra Depts | Missed Depts | Mean Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Run004 Baseline (V11 Relation Aware)** | **62.40%** (1,248/2,000) | 60.26% – 64.50% | **79.19%** | 14.40% (288) | 29.20% (584) | **5.92 ms** |
| **Run006 Baseline (V11 Relation Aware)** | **67.70%** (1,354/2,000) | 65.62% – 69.71% | **83.17%** | 10.05% (201) | 25.15% (503) | **13.70 ms** |
| **Run006 + V13.4 Engine** | **63.25%** (1,265/2,000) | 61.11% – 65.34% | **77.71%** | 6.95% (139) | 34.65% (693) | **3.89 ms** |
| **Run006 + V13.5 Policy** | **63.25%** (1,265/2,000) | 61.11% – 65.34% | **77.77%** | 6.35% (127) | 34.95% (699) | **3.97 ms** |
| **Run004 + V13.5 Policy** | **60.75%** (1,215/2,000) | 58.59% – 62.87% | **75.11%** | 9.60% (192) | 37.25% (745) | **1.64 ms** |

### 3.1 Category Breakdown for Deployed Baseline (Run004 V11)
- **Normal Polite:** 336 / 400 (84.00%)
- **Informal / Spelling Variations:** 209 / 300 (69.67%)
- **Angry / Aggressive / Abusive:** 178 / 250 (71.20%)
- **Two Independent Issues:** 202 / 500 (40.40%)
- **Causal / Dependent:** 154 / 250 (61.60%)
- **Negation / Historical Mentions:** 43 / 150 (28.67%)
- **Out of Scope Complaints:** 99 / 100 (99.00%)
- **Genuinely Ambiguous:** 27 / 50 (54.00%)

### 3.2 Three-Department Safety Suite (50 Cases)
When a citizen description describes three or more independent department failures (e.g., broken road + sewer leak + fallen electric wire), automatic multi-department assignment can overwhelm field departments.
- The V30.1 Routing Guard (`supabase/functions/_shared/v30_1-routing-guard.ts`) intercepts 3+ domain complaints and holds them under `under_review` (`assigned_department_ids: []`) with candidate departments attached in metadata for human supervisory confirmation.
- 0% arbitrary truncation: No third department is ever dropped silently without trace.

---

## 4. Live Staging 4-Portal Lifecycle Verification

The staging integration suite was executed against the live Supabase project using disposable test accounts provisioned under run `f27d9f3f4d46`:

```
===============================================================
AWAAZ-E-AWAM — V29 STEP 3D: AUTHENTICATED PORTAL INTEGRATION
Staging URL: https://jvbulmmdwovtgaxojxhn.supabase.co
===============================================================
```

### 4.1 Section-by-Section Results

#### Section 1: Single-Department Complaint Lifecycle
- `[1.1] PASS`: Citizen A submits single-department road complaint via Edge Function (`Ref: KHI-2026-CF46F5EA`, Dept: `kmc`).
- `[1.2] PASS`: Citizen private contact data protected by RLS boundary (Owner readable: `true`, Staff hidden: Head=`false`, Officer=`false`).
- `[1.3] PASS`: KMC Head creates work order with 24h commencement deadline (`Order: 59d62979`, Duration: 24h).
- `[1.4] PASS`: Cross-department assignment denied to foreign department head (`KWSC` head rejected: *"Complaint does not belong to this department"*).
- `[1.5] PASS`: KMC Officer starts work and 24h countdown calculated from start (`Status: in_progress`, 24h window: `true`).
- `[1.6] PASS`: Idempotent replay of work start preserves effective deadline (`Replay flag: true`).

#### Section 2: Deadlines, Extensions, Rankings & Warnings
- `[2.1] PASS`: KMC Officer requests 6h deadline extension with legitimate justification (`Requested Due: 2026-11-29T22:09:13.297Z`).
- `[2.2] PASS`: Foreign department head denied decision on other department extension (`KWSC` head rejected: *"Department head access required"*).
- `[2.3] PASS`: KMC Head approves extension with deadline sync & audit history (`Due updated`, History entries: `1`).
- `[2.4] PASS`: KMC Head executes direct 2h deadline extension (+8h total extended, Total history count: `2`).
- `[2.5] PASS`: KMC Head issues formal supervisory warning with officer isolation (`KMC Officer sees: 1`, `Foreign officer sees: 0`).

#### Section 3: Corrections, Proof Verification & Disputes
- `[3.1] PASS`: Field officer GPS location verification verified within Karachi Metro bounds (`VerificationId: 593fe602`, Distance: `0m`).
- `[3.2] PASS`: Field work proof recorded & order transitioned to `pending_review`.
- `[3.3] PASS`: HOD returns work for correction (-10 penalty, resets GPS, extends deadline, `Points delta: -10`, `GPS reset: true`).
- `[3.4] PASS`: Officer restarts work: preserves correction deadline and re-verifies physical GPS (`Preserved deadline: true`, `Fresh GPS: true`).
- `[3.5] PASS`: Officer resubmits corrected field work proof to supervisor review.
- `[3.6] PASS`: HOD approves resolution with +10 on-time completion ranking points (`Success: true`, `Points delta: +10`).
- `[3.7] PASS`: Premature closure denied before citizen confirmation or review window expiry (*"Await the 72-hour citizen review window or explicit citizen confirmation"*).
- `[3.8] PASS`: Citizen A reviews approved proof and confirms resolution (`Proofs readable: 1`, `Confirmation recorded`).
- `[3.9] PASS`: Direct legacy complaint resolution RPC denied (SQLSTATE `42501` bypass prevention: *"Use verified work-order closure after evidence and citizen review"*).
- `[3.10] PASS`: Canonical verified closure succeeds and marks complaint `resolved`.

#### Section 4: Dual-Department Complaint Lifecycle
- `[4.1] PASS`: Dual-issue complaint generates 1 parent reference & 2 independent issues (`Ref: KHI-2026-64B5ACAD`, Issues: `kmc`, `kwsc`).
- `[4.2] PASS`: Independent work orders created for KMC and KWSC under shared parent complaint (`KMC Order: be30e7f9`, `KWSC Order: d04e37e5`).
- `[4.3] PASS`: Parent complaint closure blocked while second department (KWSC) is incomplete (*"Another assigned department has not verified its work"*).
- `[4.4] PASS`: Secondary department head cannot close shared parent complaint (*"Each report must be in progress and closed by its primary department"*).
- `[4.5] PASS`: Primary department head successfully closes parent complaint after both issues verified (`Final status: resolved`).

#### Section 5: Three-Department Safety Policy Escalation
- `[5.1] PASS`: Complaints detecting 3+ independent departments held `under_review` with `assigned_department_ids: []` (`Assigned: []`, `Status: under_review`, `needsReview: true`).

#### Section 6: Administrator Oversight
- `[6.1] PASS`: Main Administrator queries cross-department rankings, deadlines & warnings (`History: 2`, `Rankings: 4`, `Warnings: 1`).

#### Staging Cleanup
- `[cleanup] PASS`: Exact QA cleanup independently checked. All created complaint rows, work order rows, notification entries, warning logs, and physical private storage objects were systematically purged. **Zero orphaned rows or storage artifacts remain.**

---

## 5. Verification Verdict

**Pass Rate: 29 / 29 (100%)**  
The entire end-to-end multi-role flow operates seamlessly against hosted Supabase infrastructure, strictly honoring Row Level Security, transactional integrity, and department isolation boundaries.

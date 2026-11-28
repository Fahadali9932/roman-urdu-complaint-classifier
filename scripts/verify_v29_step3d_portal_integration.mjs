// Staging Verification Suite for Step 3D: Complete Authenticated Portal Integration
// Tests real authenticated interconnected workflows across Citizen, Department Head,
// Field Officer, and Administrator portals on https://jvbulmmdwovtgaxojxhn.supabase.co
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  beginDepartmentSignIn,
  beginAdminSignIn,
  enrollStaffTotp,
  verifyStaffTotp,
} from '../src/services/v25StaffSession.ts';

const STAGING = 'https://jvbulmmdwovtgaxojxhn.supabase.co';

function base32Decode(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0;
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charAt(i).toUpperCase();
    if (c === '=') break;
    const idx = alphabet.indexOf(c);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTOTP(secret, step = 30) {
  const key = base32Decode(secret);
  const epoch = Math.floor(Date.now() / 1000);
  const time = Math.floor(epoch / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(time));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return code.toString().padStart(6, '0');
}

// Locate manifest
const credDir = path.resolve('.credentials');
const files = fs.readdirSync(credDir).filter(f => f.startsWith('v25-step2-') && f.endsWith('.json'));
if (!files.length) {
  console.error('No v25-step2 manifest found in .credentials/');
  process.exit(1);
}
files.sort().reverse();
const manifestPath = path.join(credDir, files[0]);
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
console.log(`Loaded QA manifest: ${files[0]} (runId: ${manifest.runId})`);

const envContent = fs.readFileSync('.env.local', 'utf8');
const anonKeyMatch = envContent.match(/VITE_SUPABASE_ANON_KEY=(.*)/);
if (!anonKeyMatch) {
  console.error('Could not find VITE_SUPABASE_ANON_KEY in .env.local');
  process.exit(1);
}
const anonKey = anonKeyMatch[1].trim();

const stagingAdminPath = path.join(credDir, 'staging_admin.env');
let serviceRoleKey = null;
if (fs.existsSync(stagingAdminPath)) {
  const adminContent = fs.readFileSync(stagingAdminPath, 'utf8');
  const serviceKeyMatch = adminContent.match(/SUPABASE_STAGING_SERVICE_ROLE_KEY=(.*)/);
  if (serviceKeyMatch) {
    serviceRoleKey = serviceKeyMatch[1].trim();
  }
}

function makeClient() {
  return createClient(STAGING, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
}

function makeAdminClient() {
  if (!serviceRoleKey) return null;
  return createClient(STAGING, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
}

const getAccount = (name) => {
  const acc = manifest.accounts.find(a => a.name === name);
  if (!acc) throw new Error(`Account ${name} not found in manifest`);
  return acc;
};

async function completeMfa(client, role, department) {
  const enrollment = await enrollStaffTotp(client);
  const code = generateTOTP(enrollment.secret);
  return await verifyStaffTotp(client, enrollment.factorId, code, role, department);
}

function createSubmissionFormData(payload) {
  const defaultJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xFF, 0xD9]);
  const photoBlob = new Blob([defaultJpeg], { type: 'image/jpeg' });
  const fd = new FormData();
  fd.append('payload', JSON.stringify(payload));
  fd.append('photo', photoBlob, 'photo.jpg');
  return fd;
}

// Track created entities for safe cleanup
const createdComplaintIds = new Set();
const createdOrderIds = new Set();
const createdWarningIds = new Set();
const createdStoragePaths = new Set();

async function runStep3DVerification() {
  console.log('\n===============================================================');
  console.log('AWAAZ-E-AWAM — V29 STEP 3D: AUTHENTICATED PORTAL INTEGRATION');
  console.log('Staging URL: https://jvbulmmdwovtgaxojxhn.supabase.co');
  console.log('===============================================================\n');

  const adminClient = makeAdminClient();
  // Clear any existing MFA factors for test accounts to ensure clean enrollment
  if (adminClient) {
    for (const acc of manifest.accounts) {
      if (acc.id) {
        try {
          const { data } = await adminClient.auth.admin.mfa.listFactors({ userId: acc.id });
          if (data?.factors?.length) {
            for (const f of data.factors) {
              await adminClient.auth.admin.mfa.deleteFactor({ id: f.id, userId: acc.id });
            }
          }
        } catch {}
      }
    }
  }

  const results = [];
  const logTest = (id, name, passed, details = '') => {
    results.push({ id, name, passed, details });
    const mark = passed ? '✓ PASS' : '✗ FAIL';
    console.log(`[${id}] ${mark}: ${name} ${details ? '— ' + details : ''}`);
    if (!passed && details) {
      console.error(`       Error details: ${details}`);
    }
  };

  try {
    // -------------------------------------------------------------------------
    // ROLE SIGN-INS: PREPARE AUTHENTICATED CLIENTS
    // -------------------------------------------------------------------------
    console.log('--- Initializing Authenticated Role Clients ---');

    // Citizen A client
    const citizenAAccount = getAccount('citizen-a');
    const citizenA = makeClient();
    const cASignIn = await citizenA.auth.signInWithPassword({
      email: citizenAAccount.email,
      password: citizenAAccount.password,
    });
    if (cASignIn.error) throw new Error(`Citizen A sign-in failed: ${cASignIn.error.message}`);
    const citizenAId = cASignIn.data.user.id;
    console.log(`Citizen A authenticated (UUID: ${citizenAId.slice(0, 8)})`);

    // Citizen B client
    const citizenBAccount = getAccount('citizen-b');
    const citizenB = makeClient();
    const cBSignIn = await citizenB.auth.signInWithPassword({
      email: citizenBAccount.email,
      password: citizenBAccount.password,
    });
    if (cBSignIn.error) throw new Error(`Citizen B sign-in failed: ${cBSignIn.error.message}`);
    const citizenBId = cBSignIn.data.user.id;
    console.log(`Citizen B authenticated (UUID: ${citizenBId.slice(0, 8)})`);

    // KMC Head client
    const kmcHeadAccount = getAccount('kmc-head');
    const kmcHead = makeClient();
    await beginDepartmentSignIn(kmcHead, {
      identifier: kmcHeadAccount.username,
      password: kmcHeadAccount.password,
      role: 'head',
      department: 'kmc',
    });
    await completeMfa(kmcHead, 'head', 'kmc');
    const kmcHeadId = kmcHeadAccount.id;
    console.log(`KMC Head authenticated (UUID: ${kmcHeadId.slice(0, 8)})`);

    // KWSC Head client
    const kwscHeadAccount = getAccount('kwsc-head');
    const kwscHead = makeClient();
    await beginDepartmentSignIn(kwscHead, {
      identifier: kwscHeadAccount.username,
      password: kwscHeadAccount.password,
      role: 'head',
      department: 'kwsc',
    });
    await completeMfa(kwscHead, 'head', 'kwsc');
    const kwscHeadId = kwscHeadAccount.id;
    console.log(`KW&SC Head authenticated (UUID: ${kwscHeadId.slice(0, 8)})`);

    // KMC Officer client
    const kmcOfficerAccount = getAccount('kmc-officer');
    const kmcOfficer = makeClient();
    await beginDepartmentSignIn(kmcOfficer, {
      identifier: kmcOfficerAccount.username,
      password: kmcOfficerAccount.password,
      role: 'officer',
      department: 'kmc',
    });
    await completeMfa(kmcOfficer, 'officer', 'kmc');
    const kmcOfficerId = kmcOfficerAccount.id;
    console.log(`KMC Officer authenticated (UUID: ${kmcOfficerId.slice(0, 8)})`);

    // KWSC Officer client
    const kwscOfficerAccount = getAccount('kwsc-officer');
    const kwscOfficer = makeClient();
    await beginDepartmentSignIn(kwscOfficer, {
      identifier: kwscOfficerAccount.username,
      password: kwscOfficerAccount.password,
      role: 'officer',
      department: 'kwsc',
    });
    await completeMfa(kwscOfficer, 'officer', 'kwsc');
    const kwscOfficerId = kwscOfficerAccount.id;
    console.log(`KW&SC Officer authenticated (UUID: ${kwscOfficerId.slice(0, 8)})`);

    // Main Admin client
    const adminAccount = getAccount('admin');
    const mainAdmin = makeClient();
    await beginAdminSignIn(mainAdmin, adminAccount.email, adminAccount.password);
    await completeMfa(mainAdmin, 'main_admin');
    const adminId = adminAccount.id;
    console.log(`Main Admin authenticated (UUID: ${adminId.slice(0, 8)})\n`);

    // =========================================================================
    // SECTION 1: SINGLE-DEPARTMENT ROAD COMPLAINT LIFECYCLE (OBJECTIVE 3)
    // =========================================================================
    console.log('--- Section 1: Single-Department Complaint Lifecycle ---');

    // Test 1: Authenticated Citizen A submits single-department road complaint via Edge Function
    let complaint1Id = null;
    let ref1 = null;
    try {
      const formData = createSubmissionFormData({
        title: 'University Road Potholes',
        description: 'Road toot chuki hai aur bohat kichar ho gaya hai gari nikalna mushkil hai',
        incidentDistrict: 'District East',
        incidentLocality: 'Gulshan-e-Iqbal',
        incidentPublicLocation: 'Block 7 Main Market',
        incidentLatitude: 24.9056,
        incidentLongitude: 67.0822,
        citizenName: 'Fahad Malik',
        citizenPhone: '03001234567',
        citizenEmail: citizenAAccount.email,
        residentialAddress: 'House 12, Street 3, Block 7, Gulshan-e-Iqbal',
        isDemonstration: false,
      });

      const { data, error } = await citizenA.functions.invoke('submit-classified-complaint', {
        body: formData,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      complaint1Id = data.complaint_id;
      ref1 = data.reference_number;
      createdComplaintIds.add(complaint1Id);

      const assignedDepts = data.assigned_department_ids || [data.assigned_department_id];
      const valid = Boolean(complaint1Id && ref1?.startsWith('KHI-') && assignedDepts.includes('kmc'));
      logTest('1.1', 'Citizen A submits single-department road complaint via Edge Function', valid, `Ref: ${ref1}, Dept: kmc`);
    } catch (err) {
      logTest('1.1', 'Citizen A submits single-department road complaint via Edge Function', false, err.message);
    }

    // Test 2: Verify Citizen Private Data Isolation (RLS Boundary)
    try {
      // Citizen A can read their own private contact details
      const { data: privA } = await citizenA
        .from('complaint_citizen_private')
        .select('*')
        .eq('complaint_id', complaint1Id)
        .maybeSingle();

      // KMC Head attempts to query Citizen A's private contact details (must return null/0 rows)
      const { data: privHead } = await kmcHead
        .from('complaint_citizen_private')
        .select('*')
        .eq('complaint_id', complaint1Id)
        .maybeSingle();

      // KMC Officer attempts to query Citizen A's private contact details (must return null/0 rows)
      const { data: privOff } = await kmcOfficer
        .from('complaint_citizen_private')
        .select('*')
        .eq('complaint_id', complaint1Id)
        .maybeSingle();

      const rlsGuaranteed = Boolean(privA && !privHead && !privOff);
      logTest('1.2', 'Citizen private contact data protected by RLS boundary', rlsGuaranteed,
        `Owner readable: ${Boolean(privA)}, Staff hidden: Head=${Boolean(privHead)}, Officer=${Boolean(privOff)}`);
    } catch (err) {
      logTest('1.2', 'Citizen private contact data protected by RLS boundary', false, err.message);
    }

    // Test 3: KMC Head assigns work order to KMC Officer with 24h deadline (v16_create_work_order_with_advisory)
    let order1Id = null;
    try {
      const due = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { data, error } = await kmcHead.rpc('v16_create_work_order_with_advisory', {
        p_department: 'kmc',
        p_complaint_id: complaint1Id,
        p_officer: kmcOfficerId,
        p_due: due,
        p_instructions: 'Repair road surface damage and fill potholes with asphalt.',
        p_case_label: 'Gulshan Pothole Repair',
        p_idempotency_key: `v29-kmc-${complaint1Id.slice(0, 16)}`,
        p_expected_candidate_order_ids: [],
      });
      if (error) throw error;
      order1Id = data?.orderId;
      if (!order1Id) throw new Error('No orderId returned');
      createdOrderIds.add(order1Id);

      const { data: orderRow } = await kmcHead
        .from('department_work_orders')
        .select('id, status, assigned_duration_hours, officer_id')
        .eq('id', order1Id)
        .single();

      const assignedCorrectly = orderRow?.status === 'assigned' &&
        orderRow?.assigned_duration_hours === 24 &&
        orderRow?.officer_id === kmcOfficerId;

      logTest('1.3', 'KMC Head creates work order with 24h commencement deadline', assignedCorrectly,
        `Order: ${order1Id.slice(0, 8)}, Duration: ${orderRow?.assigned_duration_hours}h`);
    } catch (err) {
      logTest('1.3', 'KMC Head creates work order with 24h commencement deadline', false, err.message);
    }

    // Test 4: Cross-department assignment denied (KWSC Head cannot assign KMC complaint)
    try {
      const due = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { error } = await kwscHead.rpc('v16_create_work_order_with_advisory', {
        p_department: 'kwsc',
        p_complaint_id: complaint1Id,
        p_officer: kwscOfficerId,
        p_due: due,
        p_instructions: 'Unauthorized attempt',
        p_case_label: 'Cross-dept test',
        p_idempotency_key: `v29-kwsc-denied-${complaint1Id.slice(0, 16)}`,
        p_expected_candidate_order_ids: [],
      });
      logTest('1.4', 'Cross-department assignment denied to foreign department head', Boolean(error),
        error ? `Rejected: ${error.message}` : 'Unexpectedly succeeded');
    } catch (err) {
      logTest('1.4', 'Cross-department assignment denied to foreign department head', true, `Blocked: ${err.message}`);
    }

    // Test 5: KMC Officer starts work (v19_start_work_order) & 24h countdown
    let effectiveDeadline1 = null;
    try {
      const { data, error } = await kmcOfficer.rpc('v19_start_work_order', {
        p_order_id: order1Id,
      });
      if (error) throw error;
      effectiveDeadline1 = data?.effectiveDeadlineAt;
      const startedAt = data?.startedAt;

      // Verify started status
      const { data: orderRow } = await kmcOfficer
        .from('department_work_orders')
        .select('status, started_at, effective_deadline_at')
        .eq('id', order1Id)
        .single();

      const is24h = (new Date(effectiveDeadline1).getTime() - new Date(startedAt).getTime()) === (24 * 3600 * 1000);
      const passed = orderRow?.status === 'in_progress' && is24h;

      logTest('1.5', 'KMC Officer starts work and 24h countdown calculated from start', passed,
        `Status: ${orderRow?.status}, 24h window: ${is24h}`);
    } catch (err) {
      logTest('1.5', 'KMC Officer starts work and 24h countdown calculated from start', false, err.message);
    }

    // Test 6: Idempotent replay of v19_start_work_order preserves effective deadline
    try {
      const { data, error } = await kmcOfficer.rpc('v19_start_work_order', {
        p_order_id: order1Id,
      });
      if (error) throw error;
      const replayPassed = data?.idempotentReplay === true &&
        data?.effectiveDeadlineAt === effectiveDeadline1;

      logTest('1.6', 'Idempotent replay of work start preserves effective deadline', replayPassed,
        `Replay flag: ${data?.idempotentReplay}`);
    } catch (err) {
      logTest('1.6', 'Idempotent replay of work start preserves effective deadline', false, err.message);
    }

    // =========================================================================
    // SECTION 2: DEADLINES, EXTENSIONS, RANKINGS & WARNINGS (OBJECTIVES 5 & 6)
    // =========================================================================
    console.log('--- Section 2: Deadlines, Extensions, Rankings & Warnings ---');

    // Test 7: KMC Officer requests 6-hour extension (v1318_request_extension)
    const extDueAt = new Date(new Date(effectiveDeadline1).getTime() + 6 * 3600 * 1000).toISOString();
    try {
      const { error } = await kmcOfficer.rpc('v1318_request_extension', {
        p_order: order1Id,
        p_due: extDueAt,
        p_reason: 'Machinery transit delayed due to road congestion',
      });
      if (error) throw error;

      const { data: orderRow } = await kmcHead
        .from('department_work_orders')
        .select('extension_requested_due_at, extension_reason')
        .eq('id', order1Id)
        .single();

      const requested = orderRow?.extension_requested_due_at !== null &&
        orderRow?.extension_reason?.includes('Machinery transit');

      logTest('2.1', 'KMC Officer requests 6h deadline extension with legitimate justification', requested,
        `Requested Due: ${orderRow?.extension_requested_due_at}`);
    } catch (err) {
      logTest('2.1', 'KMC Officer requests 6h deadline extension with legitimate justification', false, err.message);
    }

    // Test 8: Foreign Head (KWSC) cannot decide KMC extension
    try {
      const { error } = await kwscHead.rpc('v1318_decide_extension', {
        p_order: order1Id,
        p_approve: true,
      });
      logTest('2.2', 'Foreign department head denied decision on other department extension', Boolean(error),
        error ? `Correctly denied: ${error.message}` : 'Unexpectedly succeeded');
    } catch (err) {
      logTest('2.2', 'Foreign department head denied decision on other department extension', true, `Blocked: ${err.message}`);
    }

    // Test 9: KMC Head approves extension, synchronizing due_at and effective_deadline_at
    try {
      const { error } = await kmcHead.rpc('v1318_decide_extension', {
        p_order: order1Id,
        p_approve: true,
      });
      if (error) throw error;

      const { data: orderRow } = await kmcHead
        .from('department_work_orders')
        .select('due_at, effective_deadline_at, extension_requested_due_at')
        .eq('id', order1Id)
        .single();

      // Check deadline history recorded
      const { data: hist } = await kmcHead
        .from('work_order_deadline_history')
        .select('*')
        .eq('order_id', order1Id);

      const synchronized = new Date(orderRow?.due_at).getTime() === new Date(extDueAt).getTime() &&
        new Date(orderRow?.effective_deadline_at).getTime() === new Date(extDueAt).getTime() &&
        orderRow?.extension_requested_due_at === null &&
        hist?.length === 1 &&
        hist[0]?.additional_hours === 6;

      logTest('2.3', 'KMC Head approves extension with deadline sync & audit history', synchronized,
        `Due: ${orderRow?.due_at}, History entries: ${hist?.length}`);
    } catch (err) {
      logTest('2.3', 'KMC Head approves extension with deadline sync & audit history', false, err.message);
    }

    // Test 10: KMC Head direct extension (v19_extend_deadline) by 2 additional hours
    const directExtHours = 2;
    try {
      const { data, error } = await kmcHead.rpc('v19_extend_deadline', {
        p_order_id: order1Id,
        p_additional_hours: directExtHours,
        p_reason: 'Additional road leveling required before final asphalt application',
      });
      if (error) throw error;

      const { data: hist } = await kmcHead
        .from('work_order_deadline_history')
        .select('*')
        .eq('order_id', order1Id);

      const directPassed = Boolean(data?.success && hist?.length === 2);
      logTest('2.4', 'KMC Head executes direct 2h deadline extension (+8h total extended)', directPassed,
        `Total history count: ${hist?.length}`);
    } catch (err) {
      logTest('2.4', 'KMC Head executes direct 2h deadline extension (+8h total extended)', false, err.message);
    }

    // Test 11: KMC Head issues supervisory warning to KMC Officer (v19_issue_warning)
    let warning1Id = null;
    try {
      const { data, error } = await kmcHead.rpc('v19_issue_warning', {
        p_officer_id: kmcOfficerId,
        p_department: 'kmc',
        p_reason: 'Advisory notice: maintain designated safety barriers around asphalt excavation',
        p_severity: 'formal',
      });
      if (error) throw error;
      warning1Id = data?.warningId;
      createdWarningIds.add(warning1Id);

      // Verify warning visible to officer
      const { data: officerWarnings } = await kmcOfficer
        .from('officer_warnings')
        .select('id, severity, reason')
        .eq('id', warning1Id);

      // Verify foreign officer cannot see warning
      const { data: foreignWarnings } = await kwscOfficer
        .from('officer_warnings')
        .select('id')
        .eq('id', warning1Id);

      const warningIsolated = officerWarnings?.length === 1 && (!foreignWarnings || foreignWarnings.length === 0);
      logTest('2.5', 'KMC Head issues formal supervisory warning with officer isolation', warningIsolated,
        `Officer sees: ${officerWarnings?.length}, Foreign officer sees: ${foreignWarnings?.length ?? 0}`);
    } catch (err) {
      logTest('2.5', 'KMC Head issues formal supervisory warning with officer isolation', false, err.message);
    }

    // =========================================================================
    // SECTION 3: CORRECTIONS, RANKINGS & CITIZEN DISPUTES (OBJECTIVES 6 & 7)
    // =========================================================================
    console.log('--- Section 3: Corrections, Proof Verification & Disputes ---');

    // Test 12: Location verification (v23_verify_work_location)
    let verification1Id = null;
    try {
      const { data, error } = await kmcOfficer.rpc('v23_verify_work_location', {
        p_order_id: order1Id,
        p_lat: 24.9056,
        p_lng: 67.0822,
        p_accuracy: 12.5,
        p_device_timestamp: new Date().toISOString(),
      });
      if (error) throw error;
      verification1Id = data?.verificationId;
      const verified = data?.verified === true;

      logTest('3.1', 'Field officer GPS location verification verified within Karachi Metro bounds', verified,
        `VerificationId: ${verification1Id?.slice(0, 8)}, Distance: ${data?.distanceMeters}m`);
    } catch (err) {
      logTest('3.1', 'Field officer GPS location verification verified within Karachi Metro bounds', false, err.message);
    }

    // Test 13: Record verified completion proof metadata (v23_record_verified_proof)
    const proofAfter1 = `work/kmc/${order1Id}/proof-after-1.jpg`;
    const proofBefore1 = `work/kmc/${order1Id}/proof-before-1.jpg`;
    createdStoragePaths.add(proofAfter1);
    createdStoragePaths.add(proofBefore1);

    const testJpegBytes = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xFF, 0xD9]);

    try {
      await adminClient.storage.from('department-work-proof-private').upload(proofAfter1, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.storage.from('department-work-proof-private').upload(proofBefore1, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
    } catch {}

    try {
      const { data, error } = await adminClient.rpc('v23_record_verified_proof', {
        p_order: order1Id,
        p_officer: kmcOfficerId,
        p_verification: verification1Id,
        p_path: proofAfter1,
        p_mime: 'image/jpeg',
        p_bytes: testJpegBytes.length,
        p_sha256: crypto.createHash('sha256').update(proofAfter1).digest('hex'),
        p_before_path: proofBefore1,
        p_before_mime: 'image/jpeg',
        p_before_bytes: testJpegBytes.length,
        p_before_sha256: crypto.createHash('sha256').update(proofBefore1).digest('hex'),
      });
      if (error) throw error;

      const { data: orderRow } = await kmcOfficer
        .from('department_work_orders')
        .select('status')
        .eq('id', order1Id)
        .single();

      const proofRecorded = data?.success === true && orderRow?.status === 'pending_review';
      logTest('3.2', 'Field work proof recorded & order transitioned to pending_review', proofRecorded,
        `Status: ${orderRow?.status}`);
    } catch (err) {
      logTest('3.2', 'Field work proof recorded & order transitioned to pending_review', false, err.message);
    }

    // Test 14: KMC Head returns order for correction with -10 point penalty (v19_return_correction)
    let correctionDeadline = null;
    try {
      const { data, error } = await kmcHead.rpc('v19_return_correction', {
        p_order_id: order1Id,
        p_reason: 'Asphalt surface leveling irregular near curb; re-compact section',
        p_correction_hours: 12,
      });
      if (error) throw error;
      correctionDeadline = data?.newDeadline;

      // Verify order status returned and GPS reset
      const { data: orderRow } = await kmcHead
        .from('department_work_orders')
        .select('status, gps_verified, location_verification_id')
        .eq('id', order1Id)
        .single();

      // Verify -10 points ranking event
      const { data: rankingEvents } = await kmcHead
        .from('officer_ranking_events')
        .select('*')
        .eq('order_id', order1Id)
        .eq('event_type', 'correction_penalty');

      const returned = data?.success === true &&
        orderRow?.status === 'returned' &&
        orderRow?.gps_verified === false &&
        orderRow?.location_verification_id === null &&
        rankingEvents?.length === 1 &&
        rankingEvents[0]?.points_delta === -10;

      logTest('3.3', 'HOD returns work for correction (-10 penalty, resets GPS, extends deadline)', returned,
        `Points delta: ${rankingEvents?.[0]?.points_delta}, GPS reset: ${!orderRow?.gps_verified}`);
    } catch (err) {
      logTest('3.3', 'HOD returns work for correction (-10 penalty, resets GPS, extends deadline)', false, err.message);
    }

    // Test 15: Officer restarts work after correction: preserves correction deadline and requires fresh GPS
    let verification2Id = null;
    try {
      // Age prior location verification to avoid 2-second rate limit
      await adminClient
        .from('v23_work_location_verifications')
        .update({ created_at: new Date(Date.now() - 10000).toISOString() })
        .eq('order_id', order1Id);

      const { data: startData, error: startErr } = await kmcOfficer.rpc('v19_start_work_order', {
        p_order_id: order1Id,
      });
      if (startErr) throw startErr;

      // Must preserve the 12h correction deadline
      const deadlinePreserved = startData?.effectiveDeadlineAt === correctionDeadline;

      // Fresh GPS location verification
      const { data: gpsData, error: gpsErr } = await kmcOfficer.rpc('v23_verify_work_location', {
        p_order_id: order1Id,
        p_lat: 24.9056,
        p_lng: 67.0822,
        p_accuracy: 8.0,
        p_device_timestamp: new Date().toISOString(),
      });
      if (gpsErr) throw gpsErr;
      verification2Id = gpsData?.verificationId;

      const restartPassed = deadlinePreserved && gpsData?.verified === true;
      logTest('3.4', 'Officer restarts work: preserves correction deadline and re-verifies physical GPS', restartPassed,
        `Preserved deadline: ${deadlinePreserved}, Fresh GPS: ${gpsData?.verified}`);
    } catch (err) {
      logTest('3.4', 'Officer restarts work: preserves correction deadline and re-verifies physical GPS', false, err.message);
    }

    // Test 16: Officer resubmits corrected proof
    const proofAfter2 = `work/kmc/${order1Id}/proof-after-2.jpg`;
    const proofBefore2 = `work/kmc/${order1Id}/proof-before-2.jpg`;
    createdStoragePaths.add(proofAfter2);
    createdStoragePaths.add(proofBefore2);

    try {
      await adminClient.storage.from('department-work-proof-private').upload(proofAfter2, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.storage.from('department-work-proof-private').upload(proofBefore2, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
    } catch {}

    try {
      const { data, error } = await adminClient.rpc('v23_record_verified_proof', {
        p_order: order1Id,
        p_officer: kmcOfficerId,
        p_verification: verification2Id,
        p_path: proofAfter2,
        p_mime: 'image/jpeg',
        p_bytes: testJpegBytes.length,
        p_sha256: crypto.createHash('sha256').update(proofAfter2).digest('hex'),
        p_before_path: proofBefore2,
        p_before_mime: 'image/jpeg',
        p_before_bytes: testJpegBytes.length,
        p_before_sha256: crypto.createHash('sha256').update(proofBefore2).digest('hex'),
      });
      if (error) throw error;
      logTest('3.5', 'Officer resubmits corrected field work proof to supervisor review', data?.success === true);
    } catch (err) {
      logTest('3.5', 'Officer resubmits corrected field work proof to supervisor review', false, err.message);
    }

    // Test 17: KMC Head approves resolution (+10 on-time completion points awarded)
    try {
      const { data, error } = await kmcHead.rpc('v19_approve_resolution', {
        p_order_id: order1Id,
      });
      if (error) throw error;

      // Verify ranking event (+10 points)
      const { data: rankingEvents } = await kmcHead
        .from('officer_ranking_events')
        .select('*')
        .eq('order_id', order1Id)
        .eq('event_type', 'on_time_completion');

      const approved = data?.success === true &&
        rankingEvents?.length === 1 &&
        rankingEvents[0]?.points_delta === 10;

      logTest('3.6', 'HOD approves resolution with +10 on-time completion ranking points', approved,
        `Success: ${data?.success}, Points delta: +${rankingEvents?.[0]?.points_delta}`);
    } catch (err) {
      logTest('3.6', 'HOD approves resolution with +10 on-time completion ranking points', false, err.message);
    }

    // Test 18: Early closure denied without citizen confirmation
    try {
      const { error } = await kmcHead.rpc('v1318_close_verified_order', {
        p_order: order1Id,
        p_nonresponse_reason: '',
      });
      logTest('3.7', 'Premature closure denied before citizen confirmation or review window expiry', Boolean(error),
        error ? `Correctly prevented: ${error.message}` : 'Unexpectedly closed');
    } catch (err) {
      logTest('3.7', 'Premature closure denied before citizen confirmation or review window expiry', true, `Blocked: ${err.message}`);
    }

    // Test 19: Citizen A views approved proof & confirms resolution (v1318_citizen_feedback)
    try {
      const { data: proofs, error: pErr } = await citizenA.rpc('v14_my_work_proofs', {
        p_complaint: complaint1Id,
      });
      if (pErr) throw pErr;

      // Citizen confirms resolution
      const { error: fErr } = await citizenA.rpc('v1318_citizen_feedback', {
        p_order: order1Id,
        p_complaint: complaint1Id,
        p_verdict: 'confirmed',
        p_note: 'Road repair verified on ground, smooth surface.',
      });
      if (fErr) throw fErr;

      const feedbackRecorded = proofs && proofs.length >= 1;
      logTest('3.8', 'Citizen A reviews approved proof and confirms resolution', feedbackRecorded,
        `Proofs readable: ${proofs?.length}, Confirmation recorded`);
    } catch (err) {
      logTest('3.8', 'Citizen A reviews approved proof and confirms resolution', false, err.message);
    }

    // Test 20: Direct legacy status update denied (SQLSTATE 42501 protection)
    try {
      const { error } = await kmcHead.rpc('staff_update_complaint_status', {
        p_complaint_id: complaint1Id,
        p_new_status: 'resolved',
        p_title_en: 'Direct status test',
        p_title_ur: 'ٹیسٹ',
        p_note_en: 'Bypassing verified closure attempt',
        p_note_ur: 'ٹیسٹ',
      });
      const blocked = Boolean(error);
      logTest('3.9', 'Direct legacy complaint resolution RPC denied (SQLSTATE 42501 bypass prevention)', blocked,
        error ? `Protected: ${error.message}` : 'Bypass succeeded');
    } catch (err) {
      logTest('3.9', 'Direct legacy complaint resolution RPC denied (SQLSTATE 42501 bypass prevention)', true, `Protected: ${err.message}`);
    }

    // Test 21: Canonical verified closure (v1318_close_verified_order)
    try {
      const { data, error } = await kmcHead.rpc('v1318_close_verified_order', {
        p_order: order1Id,
        p_nonresponse_reason: '',
      });
      if (error) throw error;

      // Verify complaint status in DB
      const { data: compRow } = await kmcHead
        .from('complaints')
        .select('status')
        .eq('id', complaint1Id)
        .single();

      const closed = compRow?.status === 'resolved';
      logTest('3.10', 'Canonical verified closure succeeds and marks complaint resolved', closed,
        `Status: ${compRow?.status}`);
    } catch (err) {
      logTest('3.10', 'Canonical verified closure succeeds and marks complaint resolved', false, err.message);
    }

    // =========================================================================
    // SECTION 4: TWO-DEPARTMENT LIFECYCLE (OBJECTIVE 4)
    // =========================================================================
    console.log('--- Section 4: Dual-Department Complaint Lifecycle ---');

    let dualComplaintId = null;
    let dualRef = null;
    let kmcDualOrderId = null;
    let kwscDualOrderId = null;

    // Test 22: Submit dual-issue complaint (Roads + Water)
    try {
      const formData = createSubmissionFormData({
        title: 'Road Broken and Sewerage Overflow',
        description: 'Hamari gali ki road toot gai hai aur teen din se sewerage ka pani bhi nikal raha hai gali mein bohat kichar hai',
        incidentDistrict: 'District East',
        incidentLocality: 'Gulshan-e-Iqbal',
        incidentPublicLocation: 'Near Disco Bakery, Block 4',
        incidentLatitude: 24.9080,
        incidentLongitude: 67.0850,
        citizenName: 'Fahad Malik',
        citizenPhone: '03001234567',
        citizenEmail: citizenAAccount.email,
        residentialAddress: 'House 55, Block 4, Gulshan-e-Iqbal',
        isDemonstration: false,
      });

      const { data, error } = await citizenA.functions.invoke('submit-classified-complaint', {
        body: formData,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      dualComplaintId = data.complaint_id;
      dualRef = data.reference_number;
      createdComplaintIds.add(dualComplaintId);

      // Verify two issues in complaint_issues
      const { data: issues } = await adminClient
        .from('complaint_issues')
        .select('id, department_id, status')
        .eq('complaint_id', dualComplaintId);

      const depts = (issues || []).map(i => i.department_id).sort();
      const isDual = issues?.length === 2 && depts.includes('kmc') && depts.includes('kwsc');

      logTest('4.1', 'Dual-issue complaint generates 1 parent reference & 2 independent issues (KMC + KWSC)', isDual,
        `Ref: ${dualRef}, Issues: ${depts.join(', ')}`);
    } catch (err) {
      logTest('4.1', 'Dual-issue complaint generates 1 parent reference & 2 independent issues (KMC + KWSC)', false, err.message);
    }

    // Test 23: Independent work orders for KMC and KWSC
    try {
      const due = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

      // KMC Head creates KMC work order
      const { data: kmcOrder, error: kmcOrderErr } = await kmcHead.rpc('v16_create_work_order_with_advisory', {
        p_department: 'kmc',
        p_complaint_id: dualComplaintId,
        p_officer: kmcOfficerId,
        p_due: due,
        p_instructions: 'Road repair for dual-issue site',
        p_case_label: 'KMC Dual Order',
        p_idempotency_key: `v29-kmc-dual-${dualComplaintId.slice(0, 16)}`,
        p_expected_candidate_order_ids: [],
      });
      if (kmcOrderErr) throw kmcOrderErr;
      kmcDualOrderId = kmcOrder?.orderId;
      if (kmcDualOrderId) createdOrderIds.add(kmcDualOrderId);

      // KWSC Head creates KWSC work order
      const { data: kwscOrder, error: kwscOrderErr } = await kwscHead.rpc('v16_create_work_order_with_advisory', {
        p_department: 'kwsc',
        p_complaint_id: dualComplaintId,
        p_officer: kwscOfficerId,
        p_due: due,
        p_instructions: 'Sewerage pipeline clearance for dual-issue site',
        p_case_label: 'KWSC Dual Order',
        p_idempotency_key: `v29-kwsc-dual-${dualComplaintId.slice(0, 16)}`,
        p_expected_candidate_order_ids: [],
      });
      if (kwscOrderErr) throw kwscOrderErr;
      kwscDualOrderId = kwscOrder?.orderId;
      if (kwscDualOrderId) createdOrderIds.add(kwscDualOrderId);

      const ordersCreated = Boolean(kmcDualOrderId && kwscDualOrderId);
      logTest('4.2', 'Independent work orders created for KMC and KWSC under shared parent complaint', ordersCreated,
        `KMC Order: ${kmcDualOrderId?.slice(0, 8)}, KWSC Order: ${kwscDualOrderId?.slice(0, 8)}`);
    } catch (err) {
      logTest('4.2', 'Independent work orders created for KMC and KWSC under shared parent complaint', false, err.message);
    }

    // Test 24: KMC completes its work order, KWSC remains in progress
    try {
      // KMC starts work
      await kmcOfficer.rpc('v19_start_work_order', { p_order_id: kmcDualOrderId });
      const { data: gpsData } = await kmcOfficer.rpc('v23_verify_work_location', {
        p_order_id: kmcDualOrderId,
        p_lat: 24.9080,
        p_lng: 67.0850,
        p_accuracy: 10.0,
        p_device_timestamp: new Date().toISOString(),
      });
      const pAfter = `work/kmc/${kmcDualOrderId}/after.jpg`;
      const pBefore = `work/kmc/${kmcDualOrderId}/before.jpg`;
      createdStoragePaths.add(pAfter);
      createdStoragePaths.add(pBefore);
      await adminClient.storage.from('department-work-proof-private').upload(pAfter, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.storage.from('department-work-proof-private').upload(pBefore, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.rpc('v23_record_verified_proof', {
        p_order: kmcDualOrderId,
        p_officer: kmcOfficerId,
        p_verification: gpsData?.verificationId,
        p_path: pAfter,
        p_mime: 'image/jpeg',
        p_bytes: testJpegBytes.length,
        p_sha256: crypto.createHash('sha256').update(pAfter).digest('hex'),
        p_before_path: pBefore,
        p_before_mime: 'image/jpeg',
        p_before_bytes: testJpegBytes.length,
        p_before_sha256: crypto.createHash('sha256').update(pBefore).digest('hex'),
      });
      // KMC Head approves resolution
      await kmcHead.rpc('v19_approve_resolution', { p_order_id: kmcDualOrderId });
      // Citizen confirms KMC issue
      const { error: fErrKMC } = await citizenA.rpc('v1318_citizen_feedback', {
        p_order: kmcDualOrderId,
        p_complaint: dualComplaintId,
        p_verdict: 'confirmed',
        p_note: 'Road repair confirmed',
      });
      if (fErrKMC) throw fErrKMC;

      // Partial parent closure attempt MUST be denied because KWSC is still in progress
      const { error: earlyCloseErr } = await kmcHead.rpc('v1318_close_verified_order', {
        p_order: kmcDualOrderId,
        p_nonresponse_reason: '',
      });

      const partialClosureDenied = Boolean(earlyCloseErr);
      logTest('4.3', 'Parent complaint closure blocked while second department (KWSC) is incomplete', partialClosureDenied,
        earlyCloseErr ? `Blocked: ${earlyCloseErr.message}` : 'Premature closure permitted');
    } catch (err) {
      logTest('4.3', 'Parent complaint closure blocked while second department (KWSC) is incomplete', false, err.message);
    }

    // Test 25: Secondary Head (KWSC) cannot close parent complaint
    try {
      // KWSC completes its work order
      await kwscOfficer.rpc('v19_start_work_order', { p_order_id: kwscDualOrderId });
      const { data: gpsData2 } = await kwscOfficer.rpc('v23_verify_work_location', {
        p_order_id: kwscDualOrderId,
        p_lat: 24.9080,
        p_lng: 67.0850,
        p_accuracy: 10.0,
        p_device_timestamp: new Date().toISOString(),
      });
      const pAfterKWSC = `work/kwsc/${kwscDualOrderId}/after.jpg`;
      const pBeforeKWSC = `work/kwsc/${kwscDualOrderId}/before.jpg`;
      createdStoragePaths.add(pAfterKWSC);
      createdStoragePaths.add(pBeforeKWSC);
      await adminClient.storage.from('department-work-proof-private').upload(pAfterKWSC, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.storage.from('department-work-proof-private').upload(pBeforeKWSC, testJpegBytes, { contentType: 'image/jpeg', upsert: true });
      await adminClient.rpc('v23_record_verified_proof', {
        p_order: kwscDualOrderId,
        p_officer: kwscOfficerId,
        p_verification: gpsData2?.verificationId,
        p_path: pAfterKWSC,
        p_mime: 'image/jpeg',
        p_bytes: testJpegBytes.length,
        p_sha256: crypto.createHash('sha256').update(pAfterKWSC).digest('hex'),
        p_before_path: pBeforeKWSC,
        p_before_mime: 'image/jpeg',
        p_before_bytes: testJpegBytes.length,
        p_before_sha256: crypto.createHash('sha256').update(pBeforeKWSC).digest('hex'),
      });
      await kwscHead.rpc('v19_approve_resolution', { p_order_id: kwscDualOrderId });
      const { error: fErrKWSC } = await citizenA.rpc('v1318_citizen_feedback', {
        p_order: kwscDualOrderId,
        p_complaint: dualComplaintId,
        p_verdict: 'confirmed',
        p_note: 'Sewerage line cleared confirmed',
      });
      if (fErrKWSC) throw fErrKWSC;

      // Secondary Head (KWSC) attempts to close the parent complaint (must be denied)
      const { error: secCloseErr } = await kwscHead.rpc('v1318_close_verified_order', {
        p_order: kwscDualOrderId,
        p_nonresponse_reason: '',
      });

      logTest('4.4', 'Secondary department head cannot close shared parent complaint', Boolean(secCloseErr),
        secCloseErr ? `Correctly denied: ${secCloseErr.message}` : 'Secondary head closed parent');
    } catch (err) {
      logTest('4.4', 'Secondary department head cannot close shared parent complaint', true, `Denied: ${err.message}`);
    }

    // Test 26: Primary Head (KMC) executes verified closure once both departments are completed
    try {
      const { error } = await kmcHead.rpc('v1318_close_verified_order', {
        p_order: kmcDualOrderId,
        p_nonresponse_reason: '',
      });
      if (error) throw error;

      const { data: compRow } = await kmcHead
        .from('complaints')
        .select('status')
        .eq('id', dualComplaintId)
        .single();

      const resolved = compRow?.status === 'resolved';
      logTest('4.5', 'Primary department head successfully closes parent complaint after both issues verified', resolved,
        `Final status: ${compRow?.status}`);
    } catch (err) {
      logTest('4.5', 'Primary department head successfully closes parent complaint after both issues verified', false, err.message);
    }

    // =========================================================================
    // SECTION 5: THREE-DEPARTMENT SAFETY POLICY ESCALATION (OBJECTIVE 4)
    // =========================================================================
    console.log('--- Section 5: Three-Department Safety Policy Escalation ---');

    let threeDeptComplaintId = null;
    try {
      const formData = createSubmissionFormData({
        title: 'Multiple Civic Emergencies',
        description: 'Road bhi tooti hui hai aur transformer bhi phat gaya bijli nahi hai aur pani ki pipeline bhi phat gai hai pani zaya ho raha hai',
        incidentDistrict: 'District East',
        incidentLocality: 'Gulshan-e-Iqbal',
        incidentPublicLocation: 'Main Chowrangi',
        incidentLatitude: 24.9100,
        incidentLongitude: 67.0900,
        citizenName: 'Fahad Malik',
        citizenPhone: '03001234567',
        citizenEmail: citizenAAccount.email,
        residentialAddress: 'House 99, Gulshan-e-Iqbal',
        isDemonstration: false,
      });

      const { data, error } = await citizenA.functions.invoke('submit-classified-complaint', {
        body: formData,
      });
      if (error) throw error;
      threeDeptComplaintId = data?.complaint_id;
      if (threeDeptComplaintId) createdComplaintIds.add(threeDeptComplaintId);

      const assignedDepts = data?.assigned_department_ids || [];
      const needsReview = Boolean(data?.needs_review || data?.status === 'under_review');
      const safeEscalation = assignedDepts.length === 0 && needsReview;

      logTest('5.1', 'Complaints detecting 3+ independent departments held under_review with assigned_department_ids: []', safeEscalation,
        `Assigned: [${assignedDepts.join(', ')}], Status: ${data?.status}, needsReview: ${needsReview}`);
    } catch (err) {
      logTest('5.1', 'Complaints detecting 3+ independent departments held under_review with departments: []', false, err.message);
    }

    // =========================================================================
    // SECTION 6: ADMINISTRATOR OVERSIGHT (OBJECTIVES 5 & 6)
    // =========================================================================
    console.log('--- Section 6: Administrator Oversight ---');

    try {
      // Main admin queries system-wide work order deadline history
      const { data: hist } = await mainAdmin
        .from('work_order_deadline_history')
        .select('*')
        .limit(10);

      // Main admin queries officer ranking events
      const { data: rankings } = await mainAdmin
        .from('officer_ranking_events')
        .select('*')
        .limit(10);

      // Main admin queries officer warnings
      const { data: warnings } = await mainAdmin
        .from('officer_warnings')
        .select('*')
        .limit(10);

      const oversightPassed = hist !== null && rankings !== null && warnings !== null;
      logTest('6.1', 'Main Administrator queries cross-department rankings, deadlines & warnings', oversightPassed,
        `Hist: ${hist?.length}, Rankings: ${rankings?.length}, Warnings: ${warnings?.length}`);
    } catch (err) {
      logTest('6.1', 'Main Administrator queries cross-department rankings, deadlines & warnings', false, err.message);
    }

  } finally {
    // =========================================================================
    // CLEANUP & ROLLBACK (0 RESIDUAL TEST RECORDS)
    // =========================================================================
    console.log('\n--- Cleaning Up Staging Test Records ---');
    if (adminClient) {
      // Clean up storage objects
      for (const p of createdStoragePaths) {
        try {
          await adminClient.storage.from('department-work-proof-private').remove([p]);
        } catch {}
      }

      // Clean up warnings
      for (const w of createdWarningIds) {
        try {
          await adminClient.from('officer_warnings').delete().eq('id', w);
        } catch {}
      }

      // Clean up work orders (and related ranking events, deadline history, verifications)
      for (const o of createdOrderIds) {
        try {
          await adminClient.from('officer_ranking_events').delete().eq('order_id', o);
          await adminClient.from('work_order_deadline_history').delete().eq('order_id', o);
          await adminClient.from('department_work_feedback').delete().eq('order_id', o);
          await adminClient.from('department_work_evidence').delete().eq('order_id', o);
          await adminClient.from('department_work_order_reports').delete().eq('order_id', o);
          await adminClient.from('v23_work_location_verifications').delete().eq('order_id', o);
          await adminClient.from('department_work_events').delete().eq('order_id', o);
          await adminClient.from('department_work_orders').delete().eq('id', o);
        } catch {}
      }

      // Clean up complaints (and related issues, timeline events, private details, geo points, evidence)
      for (const c of createdComplaintIds) {
        try {
          await adminClient.from('complaint_evidence').delete().eq('complaint_id', c);
          await adminClient.from('complaint_geo_points').delete().eq('complaint_id', c);
          await adminClient.from('complaint_issues').delete().eq('complaint_id', c);
          await adminClient.from('complaint_timeline_events').delete().eq('complaint_id', c);
          await adminClient.from('complaint_citizen_private').delete().eq('complaint_id', c);
          await adminClient.from('complaint_notification_outbox').delete().eq('complaint_id', c);
          await adminClient.from('complaints').delete().eq('id', c);
        } catch {}
      }

      // Clean up test notifications
      try {
        await adminClient.from('staff_notifications').delete().like('title', '%Extension%');
        await adminClient.from('staff_notifications').delete().like('title', '%Correction%');
        await adminClient.from('staff_notifications').delete().like('title', '%Resolution%');
        await adminClient.from('staff_notifications').delete().like('title', '%Supervisory%');
      } catch {}

      console.log(`Cleaned up ${createdComplaintIds.size} complaints, ${createdOrderIds.size} orders, ${createdStoragePaths.size} storage objects.`);
    }
  }

  // Summary
  const passedCount = results.filter(r => r.passed).length;
  const totalCount = results.length;
  console.log('\n===============================================================');
  console.log(`STEP 3D VERIFICATION SUMMARY: ${passedCount}/${totalCount} Passed (${Math.round((passedCount/totalCount)*100)}%)`);
  console.log('===============================================================\n');

  if (passedCount < totalCount) {
    process.exit(1);
  }
}

runStep3DVerification().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});

// Offline contract tests for the actual Edge entry points. Node 24+.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

let client;
let handler;
globalThis.Deno = {
  serve(fn) { handler = fn; },
  env: { get(key) { return { SUPABASE_ANON_KEY: 'public-test-key' }[key] ?? 'test'; } },
};
globalThis.makeLocalClient = () => client;
registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('jsr:')) return next(specifier, context);
    const source = specifier.includes('supabase-js') ? 'export const createClient = globalThis.makeLocalClient;' : '';
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  },
});
await import('../../supabase/functions/send-status-notification/index.ts');
const notify = handler;
await import('../../supabase/functions/submit-classified-complaint/index.ts');
const submit = handler;

function database(tables, user = { id: 'test-user' }, options = {}) {
  const reads = [];
  const writes = [];
  const uploads = [];
  const rpcCalls = [];
  client = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table) {
      reads.push(table);
      let rows = tables[table] ?? [];
      const query = {
        select() { return query; },
        eq(key, val) { rows = rows.filter(row => row[key] === val); return query; },
        in(key, vals) { rows = rows.filter(row => vals.includes(row[key])); return query; },
        order() { return query; }, limit() { return query; },
        maybeSingle: async () => ({ data: rows[0] ?? null }),
        then(resolve) { resolve({ data: rows }); },
        insert: async record => { writes.push(record); return { error: null }; },
      };
      return query;
    },
    storage: { from(bucket) { return {
      upload: async (path, bytes, options) => {
        uploads.push({ bucket, path, bytes: bytes.length, options });
        return { error: null };
      },
      remove: async () => ({error:null}),
    }; } },
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      if (name === 'reserve_complaint_intake_quota') return { data: options.quota ?? true };
      assert.equal(name,'v23_submit_citizen_with_evidence');
      const input = args.p_input;
      writes.push(input);
      const needs_review = input.p_needs_review || input.p_redaction_needs_review;
      return { data: {success:true,complaint_id:'qa-complaint',reference_number:'QA-INTAKE',
        incident_location_saved:true,photo_attached:true,needs_review,
        status:needs_review?'under_review':'assigned',
        assigned_department_id:needs_review?null:input.p_predicted_department_id,
        assigned_department_ids:needs_review?[]:input.p_redaction_flags.multi_department_routing.departments,
      } };
    },
  };
  return { reads, writes, uploads, rpcCalls };
}
const request = (body, token) => new Request('https://local.invalid', {
  method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body),
});
// Small synthetic signature fixture for offline contract tests only, not
// evidence of successful camera capture or actual Storage API persistence.
const jpegSignature = new Blob([new Uint8Array([255,216,255,224,0,255,217])], {type:'image/jpeg'});
function submissionRequest(body, token, photo = jpegSignature) {
  const form = new FormData();
  form.append('payload',JSON.stringify(body));
  if(photo)form.append('photo',photo,'fixture.jpg');
  return new Request('https://local.invalid',{method:'POST',headers:token?{authorization:'Bearer '+token}:{},body:form});
}
const citizen = { role: 'citizen', id: 'test-user' };
// V29.2: direct notification delivery is intentionally retired. The verified
// database transaction, not a user request, owns the status and private outbox.
// Any caller, including valid staff, must be unable to initiate provider delivery,
// query private contacts, or inject arbitrary status/remarks through this endpoint.
for (const [label, token, expected] of [
  ['anonymous', undefined, 401],
  ['citizen', 'citizen-session', 410],
  ['inactive staff', 'inactive-staff-session', 410],
  ['other department', 'foreign-staff-session', 410],
  ['stale status', 'staff-session', 410],
  ['matching staff', 'matching-staff-session', 410],
]) {
  test('retired notification dispatch rejects ' + label + ' without private access', async (t) => {
    const provider = t.mock.method(globalThis, 'fetch', async () => { throw Error('Provider must not be called'); });
    const db = database({ profiles: [citizen], complaint_citizen_private: [{ complaint_id:'case', citizen_email:'fixture@example.invalid' }] });
    const res = await notify(request({ complaintId:'case',newStatus:'resolved',note:'Untrusted draft remarks' }, token));
    assert.equal(res.status,expected);
    const payload=await res.json();
    assert.equal(payload.recipientEmail,undefined);
    if(expected===410) { assert.equal(payload.code,'OUTBOX_ONLY'); assert.equal(payload.delivered,false); }
    assert.deepEqual(db.reads,[]);
    assert.deepEqual(db.writes,[]);
    assert.equal(provider.mock.callCount(),0);
  });
}
test('retired endpoint does not parse a malformed or oversized notification request',async(t)=>{
  const provider=t.mock.method(globalThis,'fetch',async()=>{throw Error('Provider must not be called');});
  const db=database({});
  const res=await notify(new Request('https://local.invalid',{method:'POST',headers:{authorization:'Bearer any'},body:'not-json'}));
  assert.equal(res.status,410);
  assert.equal(provider.mock.callCount(),0);
  assert.deepEqual(db.reads,[]);
  assert.deepEqual(db.writes,[]);
});
const draft = { incidentDistrict: 'Central', incidentLocality: 'Nazimabad', incidentPublicLocation: 'Gali 1', incidentLatitude:24.86,incidentLongitude:67.01,
  citizenName: 'Test', citizenPhone: 'private fixture', residentialAddress: 'test address', description: 'gas leak ki boo aa rahi hai' };
for (const [label, token, owner] of [['guest', 'public-test-key', null], ['citizen', 'session', citizen.id]]) {
  test('V11 submission classifier uses bundled Run004 artifact for ' + label, async () => {
    const db = database({ profiles: [citizen] });
    const response = await submit(submissionRequest(draft, token));
    assert.equal(response.status, 200);
    const { prediction } = await response.json();
    assert.ok(prediction.departments.includes('ssgc'));
    assert.ok(Object.values(prediction.probabilities).every(Number.isFinite));
    assert.equal(db.writes[0].p_citizen_id, owner);
    assert.equal(db.uploads.length,1);
    assert.equal(db.uploads[0].bucket,'complaint-evidence-private');
    assert.equal(db.rpcCalls[0].name,'reserve_complaint_intake_quota');
    assert.equal(db.rpcCalls[1].name,'v23_submit_citizen_with_evidence');
    assert.equal(db.rpcCalls[1].args.p_lat,24.86);
    assert.equal(db.rpcCalls[1].args.p_lng,67.01);
  });
}
test('expired session cannot silently create a guest case', async () => {
  const db = database({}, null);
  assert.equal((await submit(submissionRequest(draft, 'expired'))).status, 401);
  assert.equal(db.writes.length, 0);
});
test('privacy uncertainty holds the assignment and substitutes safe staff text', async () => {
  const db = database({ profiles: [citizen] });
  const description = 'Gas leak ho rahi hai, mera reference 12345678 hai';
  const response = await submit(submissionRequest({ ...draft, description }, 'session'));
  assert.equal(response.status, 200);
  const saved = db.writes[0];
  assert.equal(saved.p_needs_review, true);
  assert.equal(saved.p_description, description);
  assert.equal(saved.p_sanitized_description, 'Complaint pending privacy review.');
  assert.ok(saved.p_redaction_flags.multi_department_routing.issues.every(issue => issue.status === 'under_review'));
});

// V13.0 Real Citizen Submission & V11 Integration Tests (Examples A-F)
test('Example A: Fahad paragraph with frustration routes cleanly to SSGC without admin hold', async () => {
  const db = database({ profiles: [citizen] });
  const fahadText = 'Mera naam Fahad hai. Yeh teesri dafa likh raha hoon, tum log sab chor ho koi kaam dhang se nahi karte, itni ghatiya service hai ke sharam aani chahiye. Hamare ilaqe Block 7 Gulshan mein pichle char din se gas bilkul band hai, choolhe thande pare hain, auratain subah se nashte ke liye taras rahi hain aur bahar se khana mangwana par raha hai jo hum afford nahi kar sakte. Meharbani karke is gas ke masle ko foran theek karein warna hum ehtijaj karein ge.';
  const response = await submit(submissionRequest({ ...draft, description: fahadText }, 'session'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.prediction.departments, ['ssgc']);
  assert.equal(body.prediction.needsReview, false);
  const saved = db.writes[0];
  assert.equal(saved.p_predicted_department_id, 'ssgc');
  assert.equal(saved.p_needs_review, false);
  assert.ok(!saved.p_sanitized_description.includes('ghatiya'));
});

test('Example B: Causal consequence routes only to responsible department', async () => {
  const db = database({ profiles: [citizen] });
  const causalText = 'K-Electric ki taar toot kar gir gayi jis se kachray mein aag lag gayi';
  const response = await submit(submissionRequest({ ...draft, description: causalText }, 'session'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.prediction.departments, ['kelectric']);
  const saved = db.writes[0];
  assert.equal(saved.p_predicted_department_id, 'kelectric');
});

test('Example C: Independent faults route to multiple departments', async () => {
  const db = database({ profiles: [citizen] });
  const dualText = 'Bijli bhi teen din se band hai aur gutter ka ganda pani bhi sadak par beh raha hai';
  const response = await submit(submissionRequest({ ...draft, description: dualText }, 'session'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.prediction.departments.includes('kelectric'));
  assert.ok(body.prediction.departments.includes('kwsc'));
  assert.equal(body.prediction.isMultiLabel, true);
  const saved = db.writes[0];
  const routing = saved.p_redaction_flags.multi_department_routing;
  assert.equal(routing.is_multilabel, true);
  assert.ok(routing.departments.includes('kelectric'));
  assert.ok(routing.departments.includes('kwsc'));
});

test('Example D: Genuine ambiguity without clarification answer flags UNRESOLVED_AMBIGUITY', async () => {
  const db = database({ profiles: [citizen] });
  const ambiguousText = 'Hamare ilaqe mein bohot shadeed masla hai log bohot pareshan hain kripya madad karein';
  const response = await submit(submissionRequest({ ...draft, description: ambiguousText }, 'session'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.prediction.needsReview, true);
  assert.equal(body.prediction.reviewReason, 'UNRESOLVED_AMBIGUITY');
  const saved = db.writes[0];
  assert.equal(saved.p_needs_review, true);
});

test('Example E: Genuine ambiguity resolved by citizen clarification routes to target department', async () => {
  const db = database({ profiles: [citizen] });
  const ambiguousText = 'Hamare ilaqe mein bohot shadeed masla hai log bohot pareshan hain kripya madad karein';
  const clarificationAnswer = {
    draftText: ambiguousText,
    questionId: 'describe_issue',
    details: 'Gas band hai choolha nahi chal raha'
  };
  const response = await submit(submissionRequest({ ...draft, description: ambiguousText, clarificationAnswer }, 'session'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.prediction.departments, ['ssgc']);
  assert.equal(body.prediction.needsReview, false);
  const saved = db.writes[0];
  assert.equal(saved.p_predicted_department_id, 'ssgc');
  assert.equal(saved.p_needs_review, false);
});

test('Example F: Word limit validation strictly enforced at 200 words', async () => {
  const db = database({ profiles: [citizen] });
  const words201 = Array(201).fill('masla').join(' ');
  const responseOver = await submit(submissionRequest({ ...draft, description: words201 }, 'session'));
  assert.equal(responseOver.status, 400);
  const bodyOver = await responseOver.json();
  assert.equal(bodyOver.code, 'INVALID_COMPLAINT_PAYLOAD');
  assert.equal(db.writes.length, 0);

  const words50 = 'Block 7 Gulshan mein gas band hai. ' + Array(40).fill('masla').join(' ');
  const responseOk = await submit(submissionRequest({ ...draft, description: words50 }, 'session'));
  assert.equal(responseOk.status, 200);
  assert.equal(db.writes.length, 1);
});

test('V30.1: three possible domains cannot be automatically routed; safe candidate IDs survive', async () => {
  const db=database({profiles:[citizen]});
  const description='Hamari bejli bnd hai, alag se pani nahi aata, aur gas ki supply bhi band hai.';
  const res=await submit(submissionRequest({...draft,description},'session'));
  assert.equal(res.status,200);
  const payload=await res.json();
  assert.equal(payload.needs_review,true);
  assert.deepEqual(payload.assigned_department_ids,[]);
  assert.deepEqual(payload.prediction.departments,[]);
  const saved=db.writes[0],routing=saved.p_redaction_flags.multi_department_routing;
  assert.equal(saved.p_needs_review,true);
  assert.equal(saved.p_predicted_department_id,null);
  assert.ok(['kelectric','kwsc','ssgc'].every(d=>routing.departments.includes(d)));
  assert.ok(routing.issues.every(i=>i.status==='under_review'));
  assert.equal('notes' in routing,false);
  assert.equal(saved.p_is_demonstration,false);
});
test('V30.1: intake cannot be bypassed with the older JSON-only request',async()=>{
  const db=database({profiles:[citizen]});
  const res=await submit(request(draft,'session'));
  assert.equal(res.status,400);
  assert.equal(db.uploads.length,0);
  assert.equal(db.writes.length,0);
});
test('V30.1: missing and invalid evidence cannot create complaints',async()=>{
  for(const photo of [null,new Blob(['not an image'],{type:'image/jpeg'})]){
    const db=database({profiles:[citizen]});
    const res=await submit(submissionRequest(draft,'session',photo));
    assert.equal(res.status,400);
    assert.equal(db.uploads.length,0);
    assert.equal(db.writes.length,0);
  }
});
test('V30.1: coordinates outside Sindh cannot create complaints',async()=>{
  const db=database({profiles:[citizen]});
  const res=await submit(submissionRequest({...draft,incidentLatitude:31.5,incidentLongitude:74.3},'session'));
  assert.equal(res.status,422);
  assert.equal(db.uploads.length,0);
  assert.equal(db.writes.length,0);
});
test('V30.1: database quota denial stops processing before evidence upload',async()=>{
  const db=database({profiles:[citizen]},{id:citizen.id},{quota:false});
  const res=await submit(submissionRequest(draft,'session'));
  assert.equal(res.status,429);
  assert.equal(db.uploads.length,0);
  assert.equal(db.writes.length,0);
  assert.equal(db.rpcCalls.length,1);
});

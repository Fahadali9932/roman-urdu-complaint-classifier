// Read-only HTTP smoke checks for the approved academic backend.
// Only GET requests with no token. No submissions, auth attempts or data mutations.
const origin = 'https://jvbulmmdwovtgaxojxhn.supabase.co';
const cases = [
  ['submit-classified-complaint', [405]],
  ['staff-credential-exchange', [405]],
  ['upload-complaint-photo', [405]],
  ['upload-department-work-proof', [401,403]],
  ['manage-department-officers', [401,403]],
  ['provision-department-staff', [401,403]],
];
let failures = 0;
for (const [name, expected] of cases) {
  try {
    const response = await fetch(origin + '/functions/v1/' + name, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json' },
    });
    await response.body?.cancel();
    const passed = expected.includes(response.status);
    console.log((passed ? 'PASS ' : 'FAIL ') + name + ': HTTP ' + response.status + ' expected ' + expected.join('/'));
    if (!passed) failures++;
  } catch (e) {
    console.error('FAIL ' + name + ': request failed (' + e.name + ')');
    failures++;
  }
}
console.log((cases.length-failures) + '/' + cases.length + ' unauthenticated GET checks passed');
if(failures) process.exitCode = 1;

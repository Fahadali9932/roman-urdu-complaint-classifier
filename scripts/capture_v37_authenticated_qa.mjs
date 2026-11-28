// V37: Real Authenticated Browser Visual QA Suite (Node 24+ & Chrome CDP)
// Executes real authenticated testing across Citizen, HOD, Officer, and Admin dashboards
// in 4 viewports (Desktop 1440, Tablet 768, Mobile 390, Small Mobile 320) in both light and dark themes.

import { createServer } from 'vite';
import { spawn } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9248;
const VITE_PORT = 5188;

const WORKTREE_DIR = path.join(root, 'docs/v37_qa/screenshots');
const ARTIFACT_DIR = 'C:\\Users\\Annihilation\\.gemini\\antigravity\\brain\\3caaefa1-3615-4655-86f5-c95c17bc0aa2\\screenshots\\v37';
const MANIFEST_FILE = path.join(root, 'docs/v37_qa/qa_manifest.json');

fs.mkdirSync(WORKTREE_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop_1440', width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false },
  { name: 'tablet_768', width: 768, height: 1024, deviceScaleFactor: 2, isMobile: false },
  { name: 'mobile_390', width: 390, height: 844, deviceScaleFactor: 3, isMobile: true },
  { name: 'small_320', width: 320, height: 568, deviceScaleFactor: 2, isMobile: true },
];

const THEMES = ['light', 'dark'];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function base32Decode(b32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (let c of b32.toUpperCase()) {
    const v = alphabet.indexOf(c);
    if (v >= 0) bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.substr(i, 8), 2));
  }
  return Buffer.from(bytes);
}

function getTOTP(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0x0f;
  const code = (((h[o] & 0x7f) << 24) | ((h[o + 1] & 0xff) << 16) | ((h[o + 2] & 0xff) << 8) | (h[o + 3] & 0xff)) % 1000000;
  return code.toString().padStart(6, '0');
}

async function elevateSessionToAAL2(adminSb, userSb, userAcc) {
  // 1. Remove existing factors for clean state
  const { data: factors } = await adminSb.auth.admin.mfa.listFactors({ userId: userAcc.id });
  for (const f of factors?.factors || []) {
    await adminSb.auth.admin.mfa.deleteFactor({ id: f.id, userId: userAcc.id });
  }

  // 2. Enroll TOTP
  const enrollRes = await userSb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Awaaz-e-Awam' });
  if (enrollRes.error) throw new Error(`Enroll failed for ${userAcc.name}: ` + enrollRes.error.message);

  // 3. Challenge and verify
  const code = getTOTP(enrollRes.data.totp.secret);
  const verifyRes = await userSb.auth.mfa.challengeAndVerify({ factorId: enrollRes.data.id, code });
  if (verifyRes.error) throw new Error(`Verify TOTP failed for ${userAcc.name}: ` + verifyRes.error.message);

  // 4. Return elevated session
  const { data: sessionData, error: sessErr } = await userSb.auth.getSession();
  if (sessErr || !sessionData.session) throw new Error(`Get elevated session failed for ${userAcc.name}`);
  return sessionData.session;
}

async function main() {
  console.log('=== AWAAZ-E-AWAM — V37 AUTHENTICATED BROWSER QA ===');

  // 1. Fetch live Supabase staging credentials
  const envAdminPath = path.join(root, '.credentials/staging_admin.env');
  const envLocalPath = path.join(root, '.env.local');
  const manifestPath = path.join(root, '.credentials/v25-step2-f27d9f3f4d46.json');

  if (!fs.existsSync(envAdminPath) || !fs.existsSync(envLocalPath) || !fs.existsSync(manifestPath)) {
    throw new Error('Missing staging credentials or test account manifest.');
  }

  const envAdmin = fs.readFileSync(envAdminPath, 'utf8');
  const envLocal = fs.readFileSync(envLocalPath, 'utf8');
  const accountsManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const url = envAdmin.match(/SUPABASE_STAGING_URL=(.*)/)[1].trim();
  const serviceKey = envAdmin.match(/SUPABASE_STAGING_SERVICE_ROLE_KEY=(.*)/)[1].trim();
  const anonKey = envLocal.match(/VITE_SUPABASE_ANON_KEY=(.*)/)[1].trim();

  const adminSb = createClient(url, serviceKey);

  const citizenAcc = accountsManifest.accounts.find((a) => a.name === 'citizen-a');
  const headAcc = accountsManifest.accounts.find((a) => a.name === 'kmc-head');
  const officerAcc = accountsManifest.accounts.find((a) => a.name === 'kmc-officer');
  const adminAcc = accountsManifest.accounts.find((a) => a.name === 'admin');

  console.log('1. Acquiring real authenticated staging sessions...');

  // Citizen (AAL1 standard)
  const citizenSb = createClient(url, anonKey);
  const cRes = await citizenSb.auth.signInWithPassword({ email: citizenAcc.email, password: citizenAcc.password });
  if (!cRes.data.session) throw new Error('Citizen sign-in failed: ' + cRes.error?.message);
  console.log('  ✓ Citizen session acquired (AAL1)');

  // Head (Elevated to AAL2)
  const headSb = createClient(url, anonKey);
  await headSb.auth.signInWithPassword({ email: headAcc.email, password: headAcc.password });
  const headAal2Session = await elevateSessionToAAL2(adminSb, headSb, headAcc);
  console.log('  ✓ KMC Head session acquired and elevated to AAL2');

  // Officer (Elevated to AAL2)
  const officerSb = createClient(url, anonKey);
  await officerSb.auth.signInWithPassword({ email: officerAcc.email, password: officerAcc.password });
  const officerAal2Session = await elevateSessionToAAL2(adminSb, officerSb, officerAcc);
  console.log('  ✓ KMC Officer session acquired and elevated to AAL2');

  // Admin (Elevated to AAL2)
  const adminUserSb = createClient(url, anonKey);
  await adminUserSb.auth.signInWithPassword({ email: adminAcc.email, password: adminAcc.password });
  const adminAal2Session = await elevateSessionToAAL2(adminSb, adminUserSb, adminAcc);
  console.log('  ✓ Admin session acquired and elevated to AAL2');

  // 2. Start Vite server on VITE_PORT
  console.log(`\n2. Starting Vite server on http://localhost:${VITE_PORT}...`);
  const server = await createServer({
    server: { port: VITE_PORT },
    configFile: path.join(root, 'vite.config.ts'),
  });
  await server.listen();
  console.log(`  ✓ Vite server running on http://localhost:${VITE_PORT}`);

  // 3. Launch headless Chrome with clean user-data-dir
  console.log('\n3. Launching headless Chrome via Chrome DevTools Protocol...');
  const tempDir = path.join(process.env.TEMP || 'C:\\Temp', 'chrome_v37_auth_' + Date.now());
  const proc = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--user-data-dir=${tempDir}`,
      'about:blank',
    ],
    { detached: true, stdio: 'ignore' }
  );

  for (let i = 0; i < 30; i++) {
    await sleep(250);
    try {
      const res = await fetch(`http://localhost:${CDP_PORT}/json/version`);
      if (res.ok) break;
    } catch {}
  }

  const targetsRes = await fetch(`http://localhost:${CDP_PORT}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));

  let reqId = 1;
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = reqId++;
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for CDP ${method}`)), 15000);
      const handler = (evt) => {
        const msg = JSON.parse(evt.data);
        if (msg.id === id) {
          clearTimeout(timer);
          ws.removeEventListener('message', handler);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        }
      };
      ws.addEventListener('message', handler);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('DOM.enable');

  // Prime origin
  await send('Page.navigate', { url: `http://localhost:${VITE_PORT}/` });
  await sleep(1000);

  const ROLES_TO_TEST = [
    {
      roleName: 'citizen',
      dashboardRoute: '/dashboard',
      slug: 'citizen_dashboard',
      sessionData: cRes.data.session,
      staffSession: null,
      expectedText: 'Dashboard',
    },
    {
      roleName: 'head',
      dashboardRoute: '/department/head',
      slug: 'dept_kmc_head_workspace',
      sessionData: headAal2Session,
      staffSession: {
        userId: headAcc.id,
        email: headAcc.email,
        role: 'head',
        departmentId: 'kmc',
        username: 'kmc.head',
        displayName: 'KMC Head Officer',
        departmentName: 'Karachi Metropolitan Corporation',
        departmentCode: 'KMC',
        authenticatedAt: new Date().toISOString(),
      },
      expectedText: 'KMC',
    },
    {
      roleName: 'officer',
      dashboardRoute: '/department/officer',
      slug: 'dept_kmc_officer_workspace',
      sessionData: officerAal2Session,
      staffSession: {
        userId: officerAcc.id,
        email: officerAcc.email,
        role: 'officer',
        departmentId: 'kmc',
        username: 'kmc.officer',
        displayName: 'KMC Field Officer',
        departmentName: 'Karachi Metropolitan Corporation',
        departmentCode: 'KMC',
        authenticatedAt: new Date().toISOString(),
      },
      expectedText: 'Field',
    },
    {
      roleName: 'admin_requests',
      dashboardRoute: '/admin/requests',
      slug: 'admin_requests_desk',
      sessionData: adminAal2Session,
      staffSession: null,
      expectedText: 'Access',
    },
    {
      roleName: 'admin_ai',
      dashboardRoute: '/admin/ai',
      slug: 'admin_ai_control_center',
      sessionData: adminAal2Session,
      staffSession: null,
      expectedText: 'Model',
    },
  ];

  const results = [];
  let totalCaptures = 0;
  let passedCaptures = 0;
  let scriptIdentifier = null;

  for (const item of ROLES_TO_TEST) {
    console.log(`\n--- Authenticating as ${item.roleName} -> ${item.dashboardRoute} ---`);

    if (scriptIdentifier) {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptIdentifier });
      scriptIdentifier = null;
    }

    const storageInjectionCode = `
      try {
        localStorage.setItem('sb-jvbulmmdwovtgaxojxhn-auth-token', ${JSON.stringify(JSON.stringify(item.sessionData))});
        ${
          item.staffSession
            ? `sessionStorage.setItem('awaaz_department_auth_session_v1', ${JSON.stringify(JSON.stringify(item.staffSession))});`
            : `sessionStorage.removeItem('awaaz_department_auth_session_v1');`
        }
      } catch (e) {
        console.error('Storage injection error', e);
      }
    `;

    const addScriptRes = await send('Page.addScriptToEvaluateOnNewDocument', {
      source: storageInjectionCode,
    });
    scriptIdentifier = addScriptRes.identifier;

    // Apply storage directly as well
    await send('Runtime.evaluate', { expression: storageInjectionCode });

    for (const vp of VIEWPORTS) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.deviceScaleFactor,
        mobile: vp.isMobile,
      });

      for (const theme of THEMES) {
        totalCaptures++;
        const filename = `v37_${item.slug}_${vp.name}_${theme}.png`;

        // Ensure storage is fresh before navigation
        await send('Runtime.evaluate', { expression: storageInjectionCode });

        // Navigate to the target route
        await send('Page.navigate', { url: `http://localhost:${VITE_PORT}${item.dashboardRoute}` });

        // Settle verification
        for (let w = 0; w < 16; w++) {
          await sleep(250);
          const checkEval = await send('Runtime.evaluate', {
            expression: `document.body.innerText.includes('Verifying secure session')`,
            returnByValue: true,
          });
          if (!checkEval?.result?.value) break;
        }
        await sleep(500);

        // Apply theme
        await send('Runtime.evaluate', {
          expression: `
            if ('${theme}' === 'dark') {
              document.documentElement.classList.add('dark');
            } else {
              document.documentElement.classList.remove('dark');
            }
          `,
        });
        await sleep(400);

        // Verify current URL and verify NO login redirect
        const stateEval = await send('Runtime.evaluate', {
          expression: `
            JSON.stringify({
              href: window.location.href,
              pathname: window.location.pathname,
              title: document.title,
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              hasOverflow: document.documentElement.scrollWidth > window.innerWidth,
              bodySnippet: document.body.innerText.slice(0, 300)
            })
          `,
          returnByValue: true,
        });

        const state = JSON.parse(stateEval.result.value);

        const isAuthorizedView = !state.pathname.includes('/login') && state.pathname === item.dashboardRoute;

        // Capture screenshot
        const screenshotRes = await send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: false,
        });

        const buffer = Buffer.from(screenshotRes.data, 'base64');
        const worktreePath = path.join(WORKTREE_DIR, filename);
        const artifactPath = path.join(ARTIFACT_DIR, filename);

        fs.writeFileSync(worktreePath, buffer);
        fs.writeFileSync(artifactPath, buffer);

        const passed = isAuthorizedView && !state.hasOverflow;
        if (passed) passedCaptures++;

        console.log(
          `[${passed ? 'PASS' : 'FAIL'}] ${filename} | Route: ${state.pathname} | Overflow: ${state.hasOverflow} (${state.scrollWidth}w vs ${state.innerWidth}w)`
        );

        results.push({
          role: item.roleName,
          targetRoute: item.dashboardRoute,
          actualPathname: state.pathname,
          viewport: vp.name,
          dimensions: `${vp.width}x${vp.height}`,
          theme,
          passed,
          isAuthorizedView,
          hasOverflow: state.hasOverflow,
          scrollWidth: state.scrollWidth,
          innerWidth: state.innerWidth,
          title: state.title,
          file: filename,
        });
      }
    }
  }

  // Save manifest
  const manifest = {
    generatedAt: new Date().toISOString(),
    totalCaptures,
    passedCaptures,
    passRate: `${((passedCaptures / totalCaptures) * 100).toFixed(1)}%`,
    captures: results,
  };

  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`\n=== QA SUMMARY: ${passedCaptures}/${totalCaptures} PASSED (${manifest.passRate}) ===`);
  console.log(`Manifest written to: ${MANIFEST_FILE}`);

  // Cleanup
  ws.close();
  proc.kill();
  await server.close();
}

main().catch((err) => {
  console.error('Fatal error in QA capture:', err);
  process.exit(1);
});

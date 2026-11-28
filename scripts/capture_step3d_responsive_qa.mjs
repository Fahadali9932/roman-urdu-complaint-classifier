import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const WORKTREE_DIR = path.join(__dirname, '..', 'docs', 'v29_step3d', 'screenshots');
const ARTIFACT_DIR = 'C:/Users/Annihilation/.gemini/antigravity/brain/3caaefa1-3615-4655-86f5-c95c17bc0aa2/screenshots/step3d';
const BASE_URL = 'http://127.0.0.1:5173';
const CDP_PORT = 9288;

if (!fs.existsSync(WORKTREE_DIR)) fs.mkdirSync(WORKTREE_DIR, { recursive: true });
if (!fs.existsSync(ARTIFACT_DIR)) fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function isPortResponding(url) {
  try {
    const res = await fetch(url);
    return res.status < 500;
  } catch {
    return false;
  }
}

async function run() {
  console.log('=== V29 STEP 3D: CAPTURING RESPONSIVE PORTAL INTEGRATION SCREENSHOTS ===\n');

  let viteProcess = null;
  const isViteUp = await isPortResponding(`${BASE_URL}/`);
  if (!isViteUp) {
    console.log('Starting local Vite dev server on port 5173...');
    const viteBin = path.join(__dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js');
    viteProcess = spawn(process.execPath, [viteBin, '--port', '5173'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe',
    });

    viteProcess.stdout?.on('data', (d) => {
      const msg = d.toString();
      if (msg.includes('Local:')) {
        console.log('Vite output:', msg.trim());
      }
    });

    viteProcess.stderr?.on('data', (d) => {
      console.error('Vite err:', d.toString());
    });

    let viteReady = false;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      if (await isPortResponding(`${BASE_URL}/`)) {
        viteReady = true;
        console.log('Vite server is ready on http://127.0.0.1:5173');
        break;
      }
    }
    if (!viteReady) {
      console.error('Failed to start Vite server.');
      if (viteProcess) viteProcess.kill();
      process.exit(1);
    }
  } else {
    console.log('Vite server already running on http://127.0.0.1:5173');
  }

  const tempDir = path.join(process.env.TEMP || 'C:\\Temp', 'chrome_v29_step3d_' + Date.now());
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--user-data-dir=${tempDir}`,
      `${BASE_URL}/`,
    ],
    { detached: true, stdio: 'ignore' }
  );

  let connected = false;
  for (let i = 0; i < 30; i++) {
    await sleep(400);
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) {
        console.log(`Connected to Chrome CDP on port ${CDP_PORT}`);
        connected = true;
        break;
      }
    } catch {}
  }

  if (!connected) {
    console.error('Failed to connect to headless Chrome.');
    if (viteProcess) viteProcess.kill();
    process.exit(1);
  }

  const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const wsUrl = pageTarget.webSocketDebuggerUrl;

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve) => (ws.onopen = resolve));

  let idCounter = 1;
  const pending = new Map();

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      pending.get(data.id)(data);
      pending.delete(data.id);
    }
  };

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = idCounter++;
      pending.set(id, (res) => {
        if (res.error) reject(new Error(res.error.message || JSON.stringify(res.error)));
        else resolve(res.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send('Page.enable');
  await send('DOM.enable');
  await send('Runtime.enable');

  async function setViewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    });
    await sleep(300);
  }

  async function navigate(url, waitMs = 1500) {
    await send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async function evalJs(expr) {
    return send('Runtime.evaluate', { expression: expr, returnByValue: true });
  }

  async function capture(filename, width = 1280, height = 800) {
    await setViewport(width, height);
    await sleep(500);
    const result = await send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(result.data, 'base64');
    const localPath = path.join(WORKTREE_DIR, filename);
    const artPath = path.join(ARTIFACT_DIR, filename);
    fs.writeFileSync(localPath, buffer);
    fs.writeFileSync(artPath, buffer);
    console.log(`✓ Saved ${filename} (${width}x${height}, ${(buffer.length / 1024).toFixed(1)} KB)`);
  }

  try {
    // -------------------------------------------------------------------------
    // 1. Citizen Complaint Submission Wizard (/submit)
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Citizen Submission Wizard: Desktop (1280x800) ---');
    await navigate(`${BASE_URL}/submit`, 2000);
    await capture('step3d_01_citizen_submit_desktop_1280.png', 1280, 800);

    console.log('\n--- 2. Citizen Submission Wizard: Tablet (768x1024) ---');
    await capture('step3d_02_citizen_submit_tablet_768.png', 768, 1024);

    console.log('\n--- 3. Citizen Submission Wizard: Mobile (390x844) ---');
    await capture('step3d_03_citizen_submit_mobile_390.png', 390, 844);

    console.log('\n--- 4. Citizen Submission Wizard: Small Mobile (320x650) ---');
    await capture('step3d_04_citizen_submit_small_320.png', 320, 650);

    // -------------------------------------------------------------------------
    // 2. Citizen Public Complaint Tracker (/track)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Citizen Public Tracker: Desktop (1280x800) ---');
    await navigate(`${BASE_URL}/track`, 1500);
    await capture('step3d_05_citizen_track_desktop_1280.png', 1280, 800);

    console.log('\n--- 6. Citizen Public Tracker: Mobile (390x844) ---');
    await capture('step3d_06_citizen_track_mobile_390.png', 390, 844);

    // -------------------------------------------------------------------------
    // 3. Department Login & Identity Selection (/department/login?dept=kmc)
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Department Login: KMC Head (Desktop 1280x800) ---');
    await navigate(`${BASE_URL}/department/login?dept=kmc`, 1500);
    await capture('step3d_07_dept_kmc_head_login_1280.png', 1280, 800);

    console.log('\n--- 8. Department Login: KMC Officer Toggle (Desktop 1280x800) ---');
    await evalJs(`
      (() => {
        const buttons = Array.from(document.querySelectorAll('button'));
        const officerBtn = buttons.find(b => b.textContent && b.textContent.includes('Operations Officer'));
        if (officerBtn) officerBtn.click();
      })()
    `);
    await sleep(600);
    await capture('step3d_08_dept_kmc_officer_login_1280.png', 1280, 800);

    console.log('\n--- 9. Department Login: KMC Head Mobile (390x844) ---');
    await evalJs(`
      (() => {
        const buttons = Array.from(document.querySelectorAll('button'));
        const headBtn = buttons.find(b => b.textContent && b.textContent.includes('Department Head'));
        if (headBtn) headBtn.click();
      })()
    `);
    await sleep(400);
    await capture('step3d_09_dept_kmc_head_login_mobile_390.png', 390, 844);

    console.log('\n--- 10. Department Login: KMC Head Small Mobile (320x650) ---');
    await capture('step3d_10_dept_kmc_head_login_small_320.png', 320, 650);

    // -------------------------------------------------------------------------
    // 4. Department Head Workspace (/department as Head)
    // -------------------------------------------------------------------------
    console.log('\n--- 11. Department Head Workspace: Desktop (1280x800) ---');
    await evalJs(`
      (() => {
        sessionStorage.setItem('awaaz_department_auth_session_v1', JSON.stringify({
          userId: 'v25_qa_kmc_head',
          loginId: 'kmc_head_qa',
          email: 'kmc.head.qa@awaaz.local',
          displayName: 'Engr. Tariq Aziz',
          role: 'head',
          departmentId: 'kmc',
          departmentName: 'Karachi Metropolitan Corporation',
          departmentCode: 'KMC',
          authenticatedAt: new Date().toISOString()
        }));
      })()
    `);
    await navigate(`${BASE_URL}/department`, 2500);
    await capture('step3d_11_dept_kmc_hod_workspace_1280.png', 1280, 800);

    console.log('\n--- 12. Department Head Workspace: Tablet (768x1024) ---');
    await capture('step3d_12_dept_kmc_hod_workspace_tablet_768.png', 768, 1024);

    console.log('\n--- 13. Department Head Workspace: Mobile (390x844) ---');
    await capture('step3d_13_dept_kmc_hod_workspace_mobile_390.png', 390, 844);

    // -------------------------------------------------------------------------
    // 5. Department Field Officer Workspace (/department as Officer)
    // -------------------------------------------------------------------------
    console.log('\n--- 14. Department Field Officer Workspace: Desktop (1280x800) ---');
    await evalJs(`
      (() => {
        sessionStorage.setItem('awaaz_department_auth_session_v1', JSON.stringify({
          userId: 'v25_qa_kmc_officer',
          loginId: 'kmc_officer_qa',
          email: 'kmc.officer.qa@awaaz.local',
          displayName: 'Insp. Farooq Ahmed',
          role: 'officer',
          departmentId: 'kmc',
          departmentName: 'Karachi Metropolitan Corporation',
          departmentCode: 'KMC',
          authenticatedAt: new Date().toISOString()
        }));
      })()
    `);
    await navigate(`${BASE_URL}/department`, 2500);
    await capture('step3d_14_dept_kmc_officer_workspace_1280.png', 1280, 800);

    console.log('\n--- 15. Department Field Officer Workspace: Tablet (768x1024) ---');
    await capture('step3d_15_dept_kmc_officer_workspace_tablet_768.png', 768, 1024);

    console.log('\n--- 16. Department Field Officer Workspace: Mobile (390x844) ---');
    await capture('step3d_16_dept_kmc_officer_workspace_mobile_390.png', 390, 844);

    console.log('\n--- 17. Department Field Officer Workspace: Small Mobile (320x650) ---');
    await capture('step3d_17_dept_kmc_officer_workspace_small_320.png', 320, 650);

    // -------------------------------------------------------------------------
    // 6. Administrator Login & AI Oversight (/admin/login and /admin/ai)
    // -------------------------------------------------------------------------
    console.log('\n--- 18. Administrator Login: Desktop (1280x800) ---');
    await navigate(`${BASE_URL}/admin/login`, 1500);
    await capture('step3d_18_admin_login_1280.png', 1280, 800);

    console.log('\n--- 19. Administrator Login: Mobile (390x844) ---');
    await capture('step3d_19_admin_login_mobile_390.png', 390, 844);

    console.log('\n--- 20. Administrator AI Control Center / Oversight: Desktop (1280x800) ---');
    await evalJs(`
      (() => {
        sessionStorage.setItem('awaaz_admin_session_v2', JSON.stringify({
          userId: 'v25_qa_main_admin',
          email: 'admin.qa@awaaz.local',
          displayName: 'Chief Administrator',
          role: 'main_admin',
          authenticatedAt: new Date().toISOString()
        }));
      })()
    `);
    await navigate(`${BASE_URL}/admin/ai`, 2500);
    await capture('step3d_20_admin_ai_control_center_1280.png', 1280, 800);

    console.log('\n--- 21. Administrator AI Control Center: Tablet (768x1024) ---');
    await capture('step3d_21_admin_ai_control_center_tablet_768.png', 768, 1024);

    console.log('\n--- 22. Administrator AI Control Center: Mobile (390x844) ---');
    await capture('step3d_22_admin_ai_control_center_mobile_390.png', 390, 844);

    console.log('\n✓ All 22 responsive verification screenshots captured across Desktop, Tablet, Mobile (390px), and Small Mobile (320px).');
  } catch (err) {
    console.error('Error during responsive capture:', err);
  } finally {
    try {
      ws.close();
    } catch {}
    try {
      chromeProcess.kill();
    } catch {}
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
    if (viteProcess) {
      try {
        viteProcess.kill();
      } catch {}
    }
    process.exit(0);
  }
}

run();

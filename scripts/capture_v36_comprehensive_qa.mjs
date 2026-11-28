// V36: Comprehensive Multi-Viewport & Dual-Theme Real-Browser QA Automation
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'v36_qa', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const chrome = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome');
const port = 9266;
const local = 'http://127.0.0.1:4173';

const viewports = [
  { name: 'desktop_1920', w: 1920, h: 1080 },
  { name: 'laptop_1440', w: 1440, h: 900 },
  { name: 'laptop_1366', w: 1366, h: 768 },
  { name: 'tablet_768', w: 768, h: 1024 },
  { name: 'mobile_393', w: 393, h: 852 },
  { name: 'mobile_390', w: 390, h: 844 },
  { name: 'small_320', w: 320, h: 568 },
];

const routes = [
  { slug: 'citizen_landing', path: '/' },
  { slug: 'citizen_track', path: '/track' },
  { slug: 'about_page', path: '/about' },
  { slug: 'contact_page', path: '/contact' },
  { slug: 'privacy_policy', path: '/privacy-policy' },
  { slug: 'terms_of_use', path: '/terms-of-use' },
  { slug: 'dept_login_general', path: '/department/login' },
  { slug: 'dept_login_head', path: '/department/head/login' },
  { slug: 'dept_login_officer', path: '/department/officer/login' },
  { slug: 'admin_login', path: '/admin/login' },
];

const themes = ['light', 'dark'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const request = async (url) => fetch(url, { signal: AbortSignal.timeout(3000) });

async function poll(fn, ms, message) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fn();
      if (r) return r;
    } catch {}
    await sleep(350);
  }
  throw new Error(message);
}

async function run() {
  console.log('=== V36 REAL-BROWSER RESPONSIVE & ACCESSIBILITY AUDIT ===');

  let preview = spawn(
    process.execPath,
    [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
    { cwd: root, stdio: 'ignore' }
  );
  await poll(async () => (await request(local)).ok, 20000, 'Vite preview server did not start on port 4173.');
  console.log('Local preview server active at ' + local);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v36-qa-chrome-'));
  const chromeProcess = spawn(chrome, [
    '--headless=new',
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${tempDir}`,
    '--disable-gpu',
    '--no-first-run',
    `${local}/`,
  ], { stdio: 'ignore' });

  let ws;
  const auditResults = [];

  try {
    const page = await poll(async () => {
      const res = await request(`http://127.0.0.1:${port}/json/list`);
      const pages = await res.json();
      return pages.find((t) => t.type === 'page' && t.url.startsWith(local));
    }, 20000, 'Chrome CDP not available on port ' + port);

    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection timeout')), 5000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = (e) => { clearTimeout(timer); reject(e); };
    });

    let seq = 0;
    const waiting = new Map();
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (waiting.has(msg.id)) {
        waiting.get(msg.id)(msg);
        waiting.delete(msg.id);
      }
    };

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }, 10000);
        waiting.set(id, (r) => {
          clearTimeout(timer);
          r.error ? reject(new Error(r.error.message)) : resolve(r.result);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('DOM.enable');

    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('Evaluation error: ' + JSON.stringify(r.exceptionDetails));
      return r.result.value;
    };

    let totalTests = 0;
    let passedTests = 0;

    for (const vp of viewports) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: vp.w,
        height: vp.h,
        deviceScaleFactor: 1,
        mobile: vp.w < 768,
      });

      for (const theme of themes) {
        await send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-color-scheme', value: theme }],
        });

        for (const route of routes) {
          totalTests++;
          await send('Page.navigate', { url: local + route.path });
          await sleep(400);

          await evaluate(`(() => {
            if ('${theme}' === 'dark') {
              document.documentElement.classList.add('dark');
              document.documentElement.setAttribute('data-theme', 'dark');
            } else {
              document.documentElement.classList.remove('dark');
              document.documentElement.setAttribute('data-theme', 'light');
            }
          })()`);
          await sleep(150);

          const layout = await evaluate(`(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            title: document.title,
            hasH1: Boolean(document.querySelector('h1')),
            dir: document.documentElement.dir || 'ltr'
          }))()`);

          const hasOverflow = layout.scrollWidth > layout.innerWidth + 1;
          const fileName = `v36_${route.slug}_${vp.name}_${theme}.png`;
          const filePath = path.join(outDir, fileName);

          const screenshot = await send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(filePath, Buffer.from(screenshot.data, 'base64'));

          if (!hasOverflow) passedTests++;
          const status = hasOverflow ? 'FAIL (Overflow)' : 'PASS';
          console.log(`[${status}] ${route.slug} | ${vp.name} (${vp.w}x${vp.h}) | ${theme} | ScrollWidth: ${layout.scrollWidth}px vs ${layout.innerWidth}px`);

          auditResults.push({
            route: route.path,
            slug: route.slug,
            viewport: vp.name,
            width: vp.w,
            height: vp.h,
            theme,
            overflow: hasOverflow,
            scrollWidth: layout.scrollWidth,
            innerWidth: layout.innerWidth,
            title: layout.title,
            screenshot: fileName,
          });
        }
      }
    }

    const manifestPath = path.join(root, 'docs', 'v36_qa', 'qa_manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      totalViewportsTested: viewports.length,
      viewports: viewports.map(v => `${v.w}x${v.h} (${v.name})`),
      themesTested: themes,
      routesTested: routes.map(r => r.path),
      totalTests,
      passedTests,
      failedTests: totalTests - passedTests,
      results: auditResults,
    }, null, 2));

    console.log('\n===============================================================');
    console.log(`V36 RESPONSIVE QA SUMMARY: ${passedTests}/${totalTests} Passed (${Math.round((passedTests/totalTests)*100)}%)`);
    console.log(`Screenshots Directory: ${outDir}`);
    console.log(`Manifest File: ${manifestPath}`);
    console.log('===============================================================\n');

    if (passedTests < totalTests) {
      process.exitCode = 1;
    }
  } finally {
    try { ws?.close(); } catch {}
    chromeProcess.kill();
    preview.kill();
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error('Fatal V36 QA error:', err);
  process.exit(1);
});

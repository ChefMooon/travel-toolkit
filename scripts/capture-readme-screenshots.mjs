/**
 * Captures the first-run Travel Toolkit home page in light mode, with no user data.
 * Command: npm run capture:readme-screenshots
 * Output: docs/images/home-light.png
 * Edit CAPTURE below to change what is shown.
 */
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPTURE = {
  route: '/',
  viewport: { width: 1440, height: 900 },
  time: '2026-12-01T12:00:00Z',
  heading: 'Travel Toolkit',
};
const output = path.join(root, 'docs/images/home-light.png');
const started = Date.now();
const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
});
let browser;
try {
  // Vite 7's listen(0) falls back to 5173; bind its HTTP server directly
  // so the OS actually chooses an unused port. Vite initializes on listen.
  await new Promise((resolve, reject) => {
    server.httpServer.once('error', reject);
    server.httpServer.listen(0, '127.0.0.1', resolve);
  });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Missing Vite port');
  const origin = `http://127.0.0.1:${address.port}`;
  console.log(`Capture server: ${origin} (node PID ${process.pid})`);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({
    viewport: CAPTURE.viewport, colorScheme: 'light', reducedMotion: 'reduce',
    locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block',
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin || ['data:', 'blob:'].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  // A new context starts with empty storage; use the app's own theme default
  // (Light) and then explicitly select Light through its settings store.
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date(CAPTURE.time));
  await page.goto(`${origin}${CAPTURE.route}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.getByRole('heading', { name: CAPTURE.heading, exact: true }).waitFor();
  await page.getByRole('link', { name: /Trip Cost/ }).first().waitFor();
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  await page.getByRole('region', { name: 'Cookie consent' }).waitFor({ state: 'hidden' });
  await page.evaluate(async () => {
    const { useSettingsStore } = await import('/src/store/settingsStore.ts');
    useSettingsStore.getState().setThemePreference('light');
    await document.fonts.ready;
  });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.waitForLoadState('networkidle');
  // Inspect the actual corner controls and their hosts, rather than relying
  // on textContent (the Router badge can render through a display: contents root).
  const cornerReport = await page.evaluate(() => {
    const points = [[1420, 885], [1400, 870]];
    const describe = (element) => ({ tag: element.tagName, id: element.id,
      class: element.getAttribute('class'), position: getComputedStyle(element).position });
    const inspect = () => points.map(([x, y]) => {
      const seen = new Set();
      const walk = (element) => {
        if (!(element instanceof Element) || seen.has(element)) return;
        seen.add(element);
        if (element.shadowRoot) {
          for (const child of element.shadowRoot.elementsFromPoint(x, y)) walk(child);
        }
        walk(element.parentNode instanceof ShadowRoot ? element.parentNode.host : element.parentNode);
      };
      for (const element of document.elementsFromPoint(x, y)) walk(element);
      return { point: [x, y], elements: [...seen].map(describe) };
    });
    const before = inspect();
    const hide = (element) => element.style.setProperty('display', 'none', 'important');
    const appRoot = document.getElementById('root');
    for (const [x, y] of points) {
      for (const element of document.elementsFromPoint(x, y)) {
        let candidate = element;
        while (candidate instanceof HTMLElement && candidate !== document.body) {
          if (candidate !== appRoot && !candidate.contains(appRoot) &&
              (getComputedStyle(candidate).position === 'fixed' ||
               (candidate.parentNode === document.body && !candidate.contains(document.querySelector('main'))))) {
            hide(candidate);
            break;
          }
          candidate = candidate.parentNode instanceof ShadowRoot ? candidate.parentNode.host : candidate.parentNode;
        }
      }
    }
    for (const element of document.querySelectorAll('[class*="TanStackRouterDevtools"], [class*="tsqd"]')) hide(element);
    return { before, after: inspect() };
  });
  console.log(`Corner DOM: ${JSON.stringify(cornerReport)}`);
  if (cornerReport.after.some(({ elements }) => elements.some((element) =>
    /TanStackRouterDevtools|tsqd/.test(element.class ?? '') || element.position === 'fixed'))) {
    throw new Error('Devtools remain at the capture corner');
  }
  await page.waitForTimeout(250);
  if (await page.getByRole('dialog').count()) throw new Error('Unexpected dialog');
  if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
  await mkdir(path.dirname(output), { recursive: true });
  await page.screenshot({ path: output, fullPage: false, animations: 'disabled' });
  console.log(`Saved docs/images/home-light.png (${CAPTURE.viewport.width}x${CAPTURE.viewport.height}, ${(await stat(output)).size} bytes) in ${((Date.now() - started) / 1000).toFixed(1)}s`);
} finally {
  try { await browser?.close(); } finally { await server.close(); }
}

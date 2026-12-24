/**
 * Captures the first-run Travel Toolkit home page in light and dark modes, with no user data.
 * Command: npm run capture:readme-screenshots
 * Output: docs/images/home-light.png and docs/images/home-dark.png
 * Edit CAPTURE below to change what is shown.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEMES = ['light', 'dark'];
const CAPTURE = {
  route: '/',
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  time: '2026-12-01T12:00:00Z',
  heading: 'Travel Toolkit',
};
const outputDir = path.join(root, 'docs/images');
const started = Date.now();
const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
});
const captures = new Map();
const mainText = new Map();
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

  for (const theme of THEMES) {
    const context = await browser.newContext({
      viewport: CAPTURE.viewport, deviceScaleFactor: CAPTURE.deviceScaleFactor, colorScheme: theme,
      reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block',
    });
    try {
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return url.origin === origin || ['data:', 'blob:'].includes(url.protocol)
          ? route.continue() : route.abort();
      });
      // A new context starts with empty storage; explicitly select the theme
      // through the app's settings store and verify the resulting attribute.
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.setFixedTime(new Date(CAPTURE.time));
      await page.goto(`${origin}${CAPTURE.route}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      const waitForLandmark = async () => {
        await page.getByRole('heading', { name: CAPTURE.heading, exact: true }).waitFor({ timeout: 30_000 });
        if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
      };
      try {
        await waitForLandmark();
      } catch {
        errors.length = 0;
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 });
        try {
          await waitForLandmark();
        } catch (retryError) {
          const bodyText = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
          throw new Error(`Failed to load ${CAPTURE.route} (${theme}): ${retryError.message}\nPage text: ${bodyText}`, { cause: retryError });
        }
      }
      await page.getByRole('link', { name: /Trip Cost/ }).first().waitFor();
      await page.locator('.hero-map[data-ready]').waitFor();
      await page.getByRole('button', { name: 'Reject', exact: true }).click();
      await page.getByRole('region', { name: 'Cookie consent' }).waitFor({ state: 'hidden' });
      await page.evaluate(async (expected) => {
        const { useSettingsStore } = await import('/src/store/settingsStore.ts');
        useSettingsStore.getState().setThemePreference(expected);
        await document.fonts.ready;
      }, theme);
      await page.waitForFunction(
        (expected) =>
          document.documentElement.dataset.theme === expected &&
          document.documentElement.style.colorScheme === expected &&
          !document.documentElement.classList.contains('theme-preload') &&
          !document.documentElement.classList.contains('theme-switching'),
        theme,
      );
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
      console.log(`Corner DOM (${theme}): ${JSON.stringify(cornerReport)}`);
      if (cornerReport.after.some(({ elements }) => elements.some((element) =>
        /TanStackRouterDevtools|tsqd/.test(element.class ?? '') || element.position === 'fixed'))) {
        throw new Error(`Devtools remain at the capture corner (${theme})`);
      }
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250);
      if (await page.getByRole('dialog').count()) throw new Error(`Unexpected dialog (${theme})`);
      const activeTheme = await page.evaluate(() => document.documentElement.dataset.theme);
      if (activeTheme !== theme) throw new Error(`Expected ${theme} theme, got ${activeTheme}`);
      if (errors.length) throw new Error(`Page errors (${theme}): ${errors.join('; ')}`);
      mainText.set(theme, (await page.locator('main').first().innerText()).trim());
      captures.set(theme, await page.screenshot({ fullPage: false, animations: 'disabled' }));
    } finally {
      await context.close();
    }
  }
} finally {
  try { await browser?.close(); } finally { await server.close(); }
}

const pngDimensions = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];
const lightPng = captures.get('light');
const darkPng = captures.get('dark');
if (!lightPng || !darkPng) throw new Error('Missing light or dark capture');
const [lightWidth, lightHeight] = pngDimensions(lightPng);
const [darkWidth, darkHeight] = pngDimensions(darkPng);
if (lightWidth !== darkWidth || lightHeight !== darkHeight) {
  throw new Error(`Screenshot dimensions differ: light=${lightWidth}x${lightHeight}, dark=${darkWidth}x${darkHeight}`);
}
if (mainText.get('light') !== mainText.get('dark')) {
  throw new Error('Visible main text differs between light and dark themes');
}
await mkdir(outputDir, { recursive: true });
for (const theme of THEMES) {
  const file = `home-${theme}.png`;
  const buffer = captures.get(theme);
  await writeFile(path.join(outputDir, file), buffer);
  console.log(`Saved docs/images/${file} (${lightWidth}x${lightHeight}, ${buffer.length} bytes)`);
}
console.log(`Main text matches across themes; finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);

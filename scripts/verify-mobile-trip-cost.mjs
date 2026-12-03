/** Verify Trip Cost add/edit controls at narrow touch and desktop viewports. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = path.join(root, '.scratch', 'mobile-trip-cost');
const widths = [320, 360, 390];
const themes = ['light', 'dark'];
const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
let browser;
let failed = false;
try {
  await new Promise((resolve, reject) => { server.httpServer.once('error', reject); server.httpServer.listen(0, '127.0.0.1', resolve); });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Missing Vite port');
  const origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(scratch, { recursive: true });
  const report = [];

  for (const theme of themes) {
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, colorScheme: theme, serviceWorkers: 'block' });
      await allowLocalApp(context, origin);
      const page = await context.newPage();
      await prepare(page, origin, theme);
      await page.getByRole('button', { name: /Add cost entry/i }).click();
      await page.waitForTimeout(150);
      const add = await measure(page, 'add', width === 390);
      if (width === 360 && theme === 'light') await page.locator('.edit-row').screenshot({ path: path.join(scratch, '360-add.png') });
      if (width === 320 || width === 390) await page.locator('.edit-row').screenshot({ path: path.join(scratch, `${width}-${theme}-add.png`) });
      failed ||= hasMobileFailure(add);

      await page.getByRole('button', { name: /Cancel/i }).first().click().catch(() => {});
      await page.getByRole('button', { name: 'Edit Hotel stay', exact: true }).click();
      await page.waitForTimeout(150);
      const edit = await measure(page, 'edit', width === 390);
      if (width === 360 && theme === 'light') await page.locator('.edit-row').screenshot({ path: path.join(scratch, '360-edit.png') });
      if (width === 320 || width === 390) await page.locator('.edit-row').screenshot({ path: path.join(scratch, `${width}-${theme}-edit.png`) });
      failed ||= hasMobileFailure(edit);
      report.push({ width, theme, add, edit });
      await context.close();
    }
  }

  const desktopContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block' });
  await allowLocalApp(desktopContext, origin);
  const desktopPage = await desktopContext.newPage();
  await prepare(desktopPage, origin, 'light');
  await desktopPage.getByRole('button', { name: /Add cost entry/i }).click();
  await desktopPage.waitForTimeout(150);
  const desktop = await desktopPage.evaluate(() => ({
    viewportWidth: innerWidth,
    fontSizes: {
      name: getComputedStyle(document.querySelector('.edit-row .ef-inp')).fontSize,
      currency: getComputedStyle(document.querySelector('.edit-row .shared-select.ef-select')).fontSize,
      type: getComputedStyle(document.querySelector('.edit-row .type-picker-form-trigger')).fontSize,
      split: getComputedStyle(document.querySelector('.edit-row .segmented-field .segmented-option')).fontSize,
      date: getComputedStyle(document.querySelector('.edit-row .date-picker-control input')).fontSize,
    },
  }));
  await desktopPage.locator('.edit-row').screenshot({ path: path.join(scratch, '1280-desktop-add.png') });
  const expectedDesktop = { name: '13px', currency: '13px', type: '13px', split: '12px', date: '13px' };
  if (JSON.stringify(desktop.fontSizes) !== JSON.stringify(expectedDesktop)) failed = true;
  report.push({ width: 1280, theme: 'light', desktop });
  await desktopContext.close();

  const output = { browser: 'Microsoft Edge (Playwright Chromium channel)', webkit: await webkitStatus(), results: report.map(({ width, theme, add, edit, desktop: desktopResult }) => desktopResult ? { width, theme, desktop: desktopResult } : { width, theme, add: summarize(add), edit: summarize(edit) }), screenshots: scratch, desktopExpectedFontSizes: expectedDesktop };
  console.log(JSON.stringify(output, null, 2));
  if (failed) throw new Error('Mobile overflow, sub-16px edit-row text control, or unexpected desktop font size detected.');
} finally { try { await browser?.close(); } finally { await server.close(); } }

async function allowLocalApp(context, origin) {
  await context.route('**/*', (route) => { const url = new URL(route.request().url()); return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort(); });
}

async function prepare(page, origin, theme) {
  await page.goto(`${origin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(700);
  const consent = page.getByRole('region', { name: 'Cookie consent' });
  if (await consent.count()) {
    const reject = consent.getByRole('button', { name: 'Reject', exact: true });
    if (await reject.count()) await reject.click({ force: true });
    await consent.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
  await page.evaluate(async (selectedTheme) => {
    const { useConsentStore } = await import('/src/store/consentStore.ts');
    useConsentStore.getState().rejectAll();
    const { useTripStore } = await import('/src/store/tripStore.ts');
    const store = useTripStore.getState();
    store.resetTrip();
    const first = store.addCouple('North group');
    store.addCouple('South group');
    store.addCost({ name: 'Hotel stay', currency: 'CAD', value: 245.5, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
    store.addCost({ name: 'Airport transfer', currency: 'CAD', value: 48, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null });
    window.__verificationGroupId = first;
    document.documentElement.dataset.theme = selectedTheme;
  }, theme);
  await page.waitForTimeout(800);
}

async function measure(page, state, checkScale) {
  const result = await page.evaluate((stateName) => {
    const root = document.documentElement;
    const container = document.querySelector('.edit-row');
    const controls = [...(container?.querySelectorAll('input,select,textarea,[role="combobox"],button') ?? [])].filter((el) => {
      const style = getComputedStyle(el); return style.display !== 'none' && style.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
    });
    const textControls = controls.filter((el) => {
      if (el.matches('input[type="checkbox"], input[type="radio"]')) return false;
      if (el.matches('input,select,textarea,[role="combobox"]')) return true;
      return el.tagName === 'BUTTON' && (el.innerText || '').trim().length > 0;
    });
    const details = (el) => ({ selector: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map((name) => `.${name}`).join('')}`, text: (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || '').trim().slice(0, 80), right: Math.round(el.getBoundingClientRect().right * 10) / 10, fontSize: getComputedStyle(el).fontSize, inputMode: el instanceof HTMLInputElement ? el.inputMode : null });
    return { state: stateName, document: { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, overflow: root.scrollWidth > root.clientWidth }, rowExists: !!container, row: container ? { scrollWidth: container.scrollWidth, clientWidth: container.clientWidth, overflow: container.scrollWidth > container.clientWidth } : null, controls: controls.map(details), textControls: textControls.map(details), overflowingControls: controls.filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5).map(details), under16px: textControls.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).map(details) };
  }, state);

  if (checkScale) {
    result.focusScale = [];
    for (const locator of ['.edit-row input:not([type="checkbox"]):not([disabled])', '.edit-row [role="combobox"]']) {
      const candidates = page.locator(locator);
      for (let index = 0; index < await candidates.count(); index += 1) {
        const candidate = candidates.nth(index);
        if (!(await candidate.isVisible()) || !(await candidate.isEnabled())) continue;
        await candidate.focus();
        result.focusScale.push({ selector: locator, index, scale: await page.evaluate(() => window.visualViewport?.scale ?? null) });
      }
    }
  }
  return result;
}

function hasMobileFailure(result) {
  const amount = result.textControls.find(({ selector }) => selector.includes('.numeric-input-field'));
  return !result.rowExists || result.document.overflow || result.row?.overflow || result.overflowingControls.length > 0 || result.under16px.length > 0 || amount?.inputMode !== 'decimal' || result.focusScale?.some(({ scale }) => scale !== null && scale !== 1);
}

function summarize(result) {
  const sizes = result.textControls.map(({ fontSize }) => parseFloat(fontSize));
  const amountInput = result.textControls.find(({ selector }) => selector.includes('.numeric-input-field'));
  return { documentOverflow: result.document.overflow, rowOverflow: result.row?.overflow ?? null, overflowingControls: result.overflowingControls.map(({ selector, right }) => ({ selector, right })), textControlCount: result.textControls.length, minTextControlFontSize: sizes.length ? `${Math.min(...sizes)}px` : null, textControlFontSizes: [...new Set(sizes)].sort((a, b) => a - b).map((size) => `${size}px`), amountInputMode: amountInput?.inputMode ?? null, under16px: result.under16px.map(({ selector, text, fontSize }) => ({ selector, text, fontSize })), focusScale: result.focusScale };
}

async function webkitStatus() {
  const { webkit } = await import('playwright');
  let candidate;
  try { candidate = await webkit.launch({ headless: true }); await candidate.close(); return 'installed and launched'; }
  catch (error) { return `unavailable (${String(error.message).split('\n')[0]})`; }
}

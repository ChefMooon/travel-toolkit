/** Reproduce print layout and PDF output for representative trip sizes. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = path.join(root, '.scratch', 'trip-print');
const cases = [
  { name: '2-groups', groups: 2 },
  { name: '5-groups-wide', groups: 5 },
  { name: '13-groups-many', groups: 13 },
  { name: 'missing-rates', groups: 2, missingRates: true },
];
const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
let browser;
const failures = [];
try {
  await new Promise((resolve, reject) => { server.httpServer.once('error', reject); server.httpServer.listen(0, '127.0.0.1', resolve); });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Missing Vite port');
  const origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  await mkdir(scratch, { recursive: true });
  const results = [];

  for (const testCase of cases) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
    await context.addInitScript(() => localStorage.setItem('travel-toolkit-consent-data', JSON.stringify({ version: 0, data: { consentChoice: 'rejected', analyticsConsent: false } })));
    await allowLocalApp(context, origin);
    const page = await context.newPage();
    await seedTrip(page, origin, testCase);
    await page.getByTestId('print-open').evaluate((button) => button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })));
    await page.getByTestId('internal-sheet').waitFor();
    for (const mode of (testCase.missingRates ? ['internal'] : ['internal', 'client'])) {
      if (mode === 'client') await page.getByRole('radio', { name: /client/i }).click();
      const sheet = page.locator(mode === 'internal' ? '[data-testid="internal-sheet"]' : '[data-testid="client-sheet"]');
      await sheet.waitFor();
      await page.emulateMedia({ media: 'print' });
      const check = await inspectPrint(page, sheet);
      const basename = `${testCase.name}-${mode}`;
      const pdfPath = path.join(scratch, `${basename}.pdf`);
      const pdf = await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true });
      const dimensions = pdfDimensions(pdf);
      const pages = pdfPageCount(pdf);
      const screenshotPath = path.join(scratch, `${basename}.png`);
      await sheet.screenshot({ path: screenshotPath, animations: 'disabled' }).catch(() => {});
      const expected = [testCase.tripName, ...testCase.groupNames, ...(mode === 'internal' ? testCase.costNames : [])];
      const absent = expected.filter((text) => !check.text.includes(text));
      const hasGrandTotal = /total/i.test(check.text);
      const hasFootnote = /prepared/i.test(check.text);
      const hasRatesNote = /manually|missing exchange rate/i.test(check.text);
      const hasMissingCurrencyNote = check.text.includes('ZZZ');
      const result = { case: testCase.name, mode, viewport: '1280x900', checks: check, expectedTextCount: expected.length, absentText: absent, hasGrandTotal, hasFootnote, hasRatesNote, hasMissingCurrencyNote, pdf: pdfPath, pages, pageSizePt: dimensions, screenshot: screenshotPath };
      const problems = [];
      if (!check.onlyPrintOverlay) problems.push('non-print overlay content displayed');
      if (!check.toolbarHidden) problems.push('print toolbar visible');
      if (check.elementsOutsidePrintableWidth.length) problems.push('element extends outside printable width');
      if (check.clippedTables.length) problems.push('table scrollWidth exceeds clientWidth');
      if (absent.length) problems.push(`missing expected text: ${absent.join(', ')}`);
      if (!hasGrandTotal) problems.push('grand total label missing');
      if (mode === 'internal' && !hasFootnote) problems.push('prepared date footnote missing');
      if (mode === 'internal' && !hasRatesNote) problems.push('rates or missing-rates note missing');
      if (testCase.missingRates && !hasMissingCurrencyNote) problems.push('missing-rate currency note for ZZZ is absent from the printed sheet');
      if (!pages) problems.push('PDF page count could not be determined');
      if (mode === 'client' && testCase.groups > 4 && dimensions.width <= dimensions.height) problems.push('wide sheet PDF is not landscape');
      result.problems = problems;
      if (problems.length) failures.push(result);
      results.push(result);
      await page.emulateMedia({ media: 'screen' });
      if (mode === 'client') await page.getByRole('radio', { name: /internal/i }).click();
    }
    await context.close();
  }
  const output = { browser: 'Microsoft Edge (Playwright Chromium channel)', browserVersion: browser.version(), enginesNotTested: ['Safari', 'Firefox'], cases: results, outputDirectory: scratch, visualCheck: 'PNG screenshots saved for review; no human visual inspection performed by this script.' };
  await writeFile(path.join(scratch, 'results.json'), JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output, null, 2));
  if (failures.length) throw new Error(`${failures.length} print case(s) failed; see results above.`);
} finally { try { await browser?.close(); } finally { await server.close(); } }

async function allowLocalApp(context, origin) {
  await context.route('**/*', (route) => { const url = new URL(route.request().url()); return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort(); });
}

async function seedTrip(page, origin, config) {
  await page.goto(`${origin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(600);
  const consent = page.getByRole('region', { name: 'Cookie consent' });
  if (await consent.count()) await consent.getByRole('button', { name: 'Reject', exact: true }).click({ force: true }).catch(() => {});
  await page.evaluate(async ({ groups, caseName, missingRates }) => {
    const { useConsentStore } = await import('/src/store/consentStore.ts');
    useConsentStore.getState().rejectAll();
    const { useTripStore } = await import('/src/store/tripStore.ts');
    const store = useTripStore.getState();
    store.resetTrip();
    store.setTripName(`Verification ${caseName} long trip name`);
    store.setTripDates('2026-11-01', '2026-11-18');
    store.setExchangeRate('CAD', 1);
    Array.from({ length: groups }, (_, index) => store.addCouple(index === 0 ? 'Northern long name for print verification' : `Group ${String(index + 1).padStart(2, '0')}`));
    const stops = ['Reykjavik', 'Long Location Name for Layout Testing', 'Copenhagen'].map((label, index) => store.addStop({ label, arriveDate: `2026-11-${String(index * 5 + 1).padStart(2, '0')}` }));
    const costNames = [];
    for (let index = 0; index < 14; index += 1) {
      const name = index === 0 ? 'Long accommodation cost name to test wrapping in the print view' : `Cost item ${index + 1}`;
      costNames.push(name);
      store.addCost({ name, currency: 'CAD', value: 42 + index * 17, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: index % 2 ? 'food' : 'accommodation', location: { kind: 'stop', stopId: stops[index % stops.length] } });
    }
    if (missingRates) store.addCost({ name: 'Missing rate cost', currency: 'ZZZ', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], type: null, location: { kind: 'trip' } });
  }, { groups: config.groups, caseName: config.name, missingRates: config.missingRates === true });
  await page.waitForTimeout(500);
  config.tripName = `Verification ${config.name} long trip name`;
  config.groupNames = ['Northern long name for print verification', ...Array.from({ length: config.groups - 1 }, (_, index) => `Group ${String(index + 2).padStart(2, '0')}`)];
  config.costNames = ['Long accommodation cost name to test wrapping in the print view', ...Array.from({ length: 13 }, (_, index) => `Cost item ${index + 2}`), ...(config.missingRates ? ['Missing rate cost'] : [])];
}

async function inspectPrint(page, sheet) {
  const selector = await sheet.evaluate((el) => el.matches('[data-testid="internal-sheet"]') ? '[data-testid="internal-sheet"]' : '[data-testid="client-sheet"]');
  return page.evaluate((targetSelector) => {
    const visible = (element) => { const style = getComputedStyle(element); return style.display !== 'none' && style.visibility !== 'hidden' && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0; };
    const outside = [...document.querySelectorAll('body *')].filter((element) => visible(element) && element !== document.querySelector('.print-view-bd') && !element.closest('.print-view-bd') && element.getBoundingClientRect().right > innerWidth + 1).map((element) => ({ tag: element.tagName, className: String(element.className), right: element.getBoundingClientRect().right }));
    const overlay = document.querySelector('.print-view-bd');
    const toolbar = document.querySelector('.print-hide');
    const target = document.querySelector(targetSelector);
    const tables = [...target.querySelectorAll('table')].map((table) => ({ scrollWidth: table.scrollWidth, clientWidth: table.clientWidth }));
    return { onlyPrintOverlay: [...document.body.children].filter(visible).every((element) => element === overlay), toolbarHidden: !toolbar || !visible(toolbar), elementsOutsidePrintableWidth: outside, clippedTables: tables.filter((table) => table.scrollWidth > table.clientWidth + 1), tables, text: document.body.innerText, sheetRect: target.getBoundingClientRect().toJSON(), overflowVisible: [...target.querySelectorAll('*')].filter((element) => getComputedStyle(element).overflowX === 'hidden' || getComputedStyle(element).overflowX === 'clip').map((element) => element.className) };
  }, selector);
}

function pdfPageCount(buffer) { return (buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length; }
function pdfDimensions(buffer) {
  const match = buffer.toString('latin1').match(/\/MediaBox\s*\[\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*\]/);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}

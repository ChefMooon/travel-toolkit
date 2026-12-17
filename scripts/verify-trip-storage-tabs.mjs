/** Verify protected persistence behavior in two same-origin tabs and failure modes. */
import { chromium, firefox, webkit } from 'playwright';

const origin = process.argv.slice(2).find((value) => !value.startsWith('--')) ?? 'http://127.0.0.1:5173';
const negativeControl = process.argv.includes('--negative-control');
const negativeControlDestructiveReset = process.argv.includes('--negative-control-destructive-reset');
const negativeControlMissingFailureFeedback = process.argv.includes('--negative-control-missing-failure-feedback');
const negativeControlBrowserClose = process.argv.includes('--negative-control-browser-close');
const negativeControlMissingVersion = process.argv.includes('--negative-control-missing-version');
const negativeControlCrossStoreLeakage = process.argv.includes('--negative-control-cross-store-leakage');
const negativeControlMissingEngineResult = process.argv.includes('--negative-control-missing-engine-result');
const negativeControlWrongContinuationBranch = process.argv.includes('--negative-control-wrong-continuation-branch');
const negativeControlExpiredToastShift = process.argv.includes('--negative-control-expired-toast-shift');
const stores = [
  { id: 'trip', key: 'travel-toolkit-trip-data' },
  { id: 'saveSlots', key: 'travel-toolkit-save-slots' },
];
const modes = ['newer-envelope', 'locks-unavailable', 'lock-rejected'];
const results = [];
let assertionFailures = [];

const engines = negativeControl || negativeControlDestructiveReset || negativeControlMissingFailureFeedback
  || negativeControlBrowserClose || negativeControlMissingVersion || negativeControlCrossStoreLeakage || negativeControlMissingEngineResult
  || negativeControlWrongContinuationBranch || negativeControlExpiredToastShift
  ? { chromium }
  : { chromium, firefox, webkit };
for (const [browserName, engine] of Object.entries(engines)) {
  let browser;
  try { browser = await engine.launch({ headless: true }); }
  catch (error) { results.push({ browser: browserName, unavailable: String(error.message).split('\n')[0] }); continue; }
  const browserResult = { browser: browserName, version: negativeControlMissingVersion ? '' : browser.version(), cases: [] };
  if (negativeControlBrowserClose) {
    let injectedFailureCaught = false;
    try {
      try {
        const context = await browser.newContext();
        try { throw new Error('injected browser work failure'); }
        finally { await context.close(); }
      } catch (error) {
        injectedFailureCaught = error.message === 'injected browser work failure';
      }
    } finally {
      await browser.close();
    }
    const browserClosedAfterFailure = !browser.isConnected();
    results.push({ ...browserResult, cases: [], injectedFailureCaught, browserClosedAfterFailure });
    record(injectedFailureCaught && browserClosedAfterFailure, `${browserName} browser closes after injected work failure`);
    continue;
  }
  try {
    let previousStoreRaw;
    for (const [storeIndex, store] of stores.entries()) {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      if (negativeControlCrossStoreLeakage && storeIndex > 0 && previousStoreRaw) {
        await context.addInitScript(({ key, raw }) => localStorage.setItem(key, raw), previousStoreRaw);
      }
      await allowOnlyOrigin(context, origin);
      const pages = [await context.newPage(), await context.newPage()];
      const cases = [];
      try {
      await pages[0].goto(`${origin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await pages[1].goto(`${origin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      const secureContext = await pages[0].evaluate(() => isSecureContext);
      const webLocksAvailable = await pages[0].evaluate(() => !!navigator.locks?.request);
      await Promise.all(pages.map((page) => waitHydrated(page)));
      let crossStoreIsolated = true;
      if (storeIndex > 0 && previousStoreRaw) {
        crossStoreIsolated = await pages[0].evaluate((key) => localStorage.getItem(key), previousStoreRaw.key) !== previousStoreRaw.raw;
        record(crossStoreIsolated, `${browserName} ${store.id} context excludes prior ${previousStoreRaw.key} bytes`);
      }
      const before = await pages[0].evaluate((key) => localStorage.getItem(key), store.key);
      await edit(pages[1], store, 'Other tab edit');
      await waitForDurability(pages[1], false);
      await pages[0].waitForFunction(({ key, previous }) => localStorage.getItem(key) !== previous, { key: store.key, previous: before }, { timeout: 8000 });
      const competingRaw = await pages[0].evaluate((key) => localStorage.getItem(key), store.key);
      previousStoreRaw = { key: store.key, raw: competingRaw };
      await armToastCapture(pages[0], 'another tab changed saved data');
      await edit(pages[0], store, 'Local unsaved edit');
      await waitForDurability(pages[0], true);
      const feedback = await waitForToast(pages[0], 'another tab changed saved data');
      const after = await pages[0].evaluate((key) => localStorage.getItem(key), store.key);
      const retainedEdit = await valueOf(pages[0], store) === 'Local unsaved edit';
      const conflict = before !== competingRaw && competingRaw === after;
      const conflictMessage = feedback.some((text) => text.includes('another tab changed saved data'));
      const expectSaveBlocked = store.id === 'saveSlots';
      const expectedSaveBlocked = negativeControlWrongContinuationBranch && store.id === 'trip' ? !expectSaveBlocked : expectSaveBlocked;
      const continuation = await attemptSaveDependentContinuation(pages[0], store, 'Local unsaved edit', {
        expectSaveBlocked: expectedSaveBlocked,
        expirePriorToast: negativeControlExpiredToastShift && store.id === 'saveSlots',
      });
      const continuationSafe = continuation.safe;
      const expectation = negativeControl && store.id === 'trip' ? false : true;
      record(conflict === expectation, `${browserName} ${store.id} conflict assertion (expected ${expectation}, got ${conflict})`);
      cases.push({ scenario: 'two-tab-conflict', key: store.key, secureContext, webLocksAvailable, crossStoreIsolated, conflict, retainedEdit, expectedMessage: conflictMessage, continuationBranch: continuation.branch, expectedContinuationBranch: expectedSaveBlocked ? 'blocked' : 'continued', continuationSafe, idDetectedFailure: continuation.idDetectedFailure, legacyCountDetectedFailure: continuation.legacyCountDetectedFailure, feedback });
      } finally { await context.close(); }
      for (const mode of modes) cases.push(await failureCase(browser, mode, origin, store));
      browserResult.cases.push(...cases);
    }
    results.push(browserResult);
  } finally {
    await browser.close();
  }
}

const expectedEngineCount = negativeControlMissingEngineResult ? 3 : Object.keys(engines).length;
record(results.length === expectedEngineCount, `browser result count (expected ${expectedEngineCount}, got ${results.length})`);
for (const result of results) {
  record(typeof result.version === 'string' && result.version.length > 0, `${result.browser} version is recorded`);
  for (const item of result.cases ?? []) {
    record(typeof item.secureContext === 'boolean' && typeof item.webLocksAvailable === 'boolean', `${result.browser} ${item.key} context metadata is recorded`);
  }
}
const expectedCaseCount = negativeControlBrowserClose ? 0 : stores.length * (modes.length + 1);
let passed = results.length === Object.keys(engines).length && results.every((result) => result.cases?.length === expectedCaseCount
  && result.cases.every((item) => item.conflict && item.retainedEdit && item.expectedMessage && item.continuationSafe && item.crossStoreIsolated !== false));
for (const result of results) {
  for (const item of result.cases ?? []) {
    record(item.conflict && item.retainedEdit && item.expectedMessage && item.continuationSafe,
      `${result.browser} ${item.scenario}/${item.key} assertions`);
    record(item.continuationBranch === item.expectedContinuationBranch,
      `${result.browser} ${item.scenario}/${item.key} continuation branch (expected ${item.expectedContinuationBranch}, got ${item.continuationBranch})`);
  }
}
passed = passed && assertionFailures.length === 0;
console.log(JSON.stringify({ origin, results, passed, assertionFailures }, null, 2));
if (!passed || assertionFailures.length) process.exitCode = 1;

async function failureCase(browser, mode, appOrigin, store) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await allowOnlyOrigin(context, appOrigin);
  if (mode === 'newer-envelope') await context.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ version: 999, state: {} })), store.key);
  if (mode === 'locks-unavailable') await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  if (mode === 'lock-rejected') await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => Promise.reject(new Error('verification rejection')) } }));
  const page = await context.newPage();
  const peer = await context.newPage();
  try {
    await page.goto(`${appOrigin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await peer.goto(`${appOrigin}/trip`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const secureContext = await page.evaluate(() => isSecureContext);
    const webLocksAvailable = await page.evaluate(() => !!navigator.locks?.request);
    await waitHydrated(page);
    await waitHydrated(peer);
    const before = await page.evaluate((key) => localStorage.getItem(key), store.key);
    const expectedToast = mode === 'newer-envelope' ? 'your data remains available in this browser' : 'this browser cannot coordinate saves';
    await armToastCapture(page, expectedToast);
    await edit(page, store, 'Protected local edit');
    await waitForDurability(page, true);
    const feedback = await waitForToast(page, expectedToast);
    const rawAfter = await peer.evaluate((key) => localStorage.getItem(key), store.key);
    const retainedEdit = await valueOf(page, store) === 'Protected local edit';
    const expectedMessage = mode === 'newer-envelope'
      ? feedback.some((text) => text.includes('your data remains available in this browser'))
      : feedback.some((text) => text.includes('this browser cannot coordinate saves'));
    const continuation = await attemptSaveDependentContinuation(page, store, 'Protected local edit', {
      destructiveReset: negativeControlDestructiveReset && mode === 'lock-rejected' && store.id === 'saveSlots',
      suppressFreshFailureFeedback: negativeControlMissingFailureFeedback && mode === 'lock-rejected' && store.id === 'saveSlots',
      expectSaveBlocked: store.id === 'saveSlots' || (store.id === 'trip' && mode !== 'newer-envelope'),
      expirePriorToast: negativeControlExpiredToastShift && store.id === 'saveSlots',
    });
    const conflict = mode === 'newer-envelope'
      ? rawAfter === before && typeof rawAfter === 'string' && JSON.parse(rawAfter).version === 999
      : rawAfter === before;
    const continuationSafe = continuation.safe;
    return { scenario: mode, key: store.key, secureContext, webLocksAvailable, conflict, retainedEdit, expectedMessage, continuationBranch: continuation.branch, expectedContinuationBranch: store.id === 'saveSlots' || (store.id === 'trip' && mode !== 'newer-envelope') ? 'blocked' : 'continued', continuationSafe, idDetectedFailure: continuation.idDetectedFailure, legacyCountDetectedFailure: continuation.legacyCountDetectedFailure, feedback };
  } finally { await context.close(); }
}

async function attemptSaveDependentContinuation(page, store, expectedValue, negativeControls = {}) {
  const tripBefore = await page.evaluate(async () => {
    const trip = (await import('/src/store/tripStore.ts')).useTripStore.getState();
    return { tripName: trip.tripName, tripId: trip.tripId, identity: trip.meta?.uuid, revision: trip.meta?.revision };
  });
  const slotsBefore = await page.evaluate(() => localStorage.getItem('travel-toolkit-save-slots'));
  if (negativeControls.suppressFreshFailureFeedback) {
    await page.evaluate(async () => {
      const { useToastStore } = await import('/src/store/toastStore.ts');
      const existing = useToastStore.getState();
      useToastStore.setState({
        toasts: [...existing.toasts, {
          id: 'negative-control-stale-failure', type: 'error', title: 'Could not save trip',
          message: 'This browser cannot coordinate saves. This stale message must not count as new feedback.',
          durationMs: 60000,
        }],
        pushToast: () => 'negative-control-suppressed',
      });
    });
    await page.waitForTimeout(50);
  }
  if (negativeControls.expirePriorToast) {
    await page.evaluate(async () => {
      const store = (await import('/src/store/toastStore.ts')).useToastStore;
      store.getState().pushToast({ type: 'error', title: 'Expired prior toast', message: 'This toast expires before the save failure.', durationMs: 120 });
    });
  }
  const toastIdsBefore = await page.evaluate(async () => (await import('/src/store/toastStore.ts')).useToastStore.getState().toasts.map((toast) => toast.id));
  if (negativeControls.expirePriorToast) await page.waitForTimeout(220);
  await page.getByRole('button', { name: /start new trip/i }).click();
  const decision = page.getByRole('dialog', { name: /start a new trip/i });
  if (!(await decision.isVisible())) return { safe: false, branch: 'unknown' };
  const saveAndNew = decision.getByRole('button', { name: /save.*start new trip/i });
  if (!(await saveAndNew.count())) return { safe: false, branch: 'unknown' };
  await saveAndNew.click();
  const panel = page.getByRole('dialog', { name: /save data slots/i });
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  await panel.getByRole('button', { name: /save.*here/i }).first().click({ timeout: 5000 });
  if (negativeControls.destructiveReset) {
    await page.evaluate(async () => (await import('/src/store/tripStore.ts')).useTripStore.getState().resetTrip());
  }
  await page.waitForTimeout(700);
  const current = await valueOf(page, store);
  const tripAfter = await page.evaluate(async () => {
    const trip = (await import('/src/store/tripStore.ts')).useTripStore.getState();
    return { tripName: trip.tripName, tripId: trip.tripId, identity: trip.meta?.uuid, revision: trip.meta?.revision };
  });
  const stillOpen = await panel.isVisible();
  const newToasts = await page.evaluate(async (ids) => (await import('/src/store/toastStore.ts')).useToastStore.getState().toasts.filter((toast) => !ids.includes(toast.id)).map((toast) => `${toast.title} ${toast.message ?? ''}`.trim().toLowerCase()), toastIdsBefore);
  const legacyCountNewToasts = await page.evaluate(async (count) => (await import('/src/store/toastStore.ts')).useToastStore.getState().toasts.slice(count).map((toast) => `${toast.title} ${toast.message ?? ''}`.trim().toLowerCase()), toastIdsBefore.length);
  const failureToast = newToasts.some((text) => text.includes('another tab changed saved data') || text.includes('cannot coordinate saves') || text.includes('remains available'));
  const slotsAfter = await page.evaluate(() => localStorage.getItem('travel-toolkit-save-slots'));
  const identityUnchanged = tripAfter.identity === tripBefore.identity && tripAfter.revision === tripBefore.revision
    && tripAfter.tripName === tripBefore.tripName && tripAfter.tripId === tripBefore.tripId;
  const expectSaveBlocked = negativeControls.expectSaveBlocked ?? true;
  if (current === expectedValue && identityUnchanged) {
    const safe = slotsAfter === slotsBefore && stillOpen && failureToast;
    return { safe: safe && expectSaveBlocked, branch: 'blocked', idDetectedFailure: failureToast, legacyCountDetectedFailure: legacyCountNewToasts.some((text) => text.includes('cannot coordinate saves') || text.includes('remains available')) };
  }
  let savedBeforeReset = false;
  try {
    const envelope = JSON.parse(slotsAfter ?? 'null');
    savedBeforeReset = envelope?.state?.slots?.some((slot) => slot?.data?.tripName === expectedValue) === true;
  } catch { savedBeforeReset = false; }
  const resetOccurred = tripAfter.identity !== tripBefore.identity || tripAfter.tripId !== tripBefore.tripId
    || tripAfter.revision !== tripBefore.revision || tripAfter.tripName !== tripBefore.tripName;
  const newSuccessFeedback = newToasts.some((text) => text.includes('saved and started new trip') || text.includes('saved before starting a new one'));
  const safe = savedBeforeReset && resetOccurred && newSuccessFeedback;
  return { safe: safe && !expectSaveBlocked, branch: 'continued', idDetectedFailure: failureToast, legacyCountDetectedFailure: legacyCountNewToasts.some((text) => text.includes('cannot coordinate saves') || text.includes('remains available')) };
}

async function edit(page, store, value) {
  await page.evaluate(async ({ id, next }) => {
    if (id === 'trip') (await import('/src/store/tripStore.ts')).useTripStore.getState().setTripName(next);
    else (await import('/src/store/saveSlotStore.ts')).useSaveSlotStore.setState((state) => ({ labels: [next, ...state.labels.slice(1)] }));
  }, { id: store.id, next: value });
}

async function valueOf(page, store) {
  return page.evaluate(async (id) => id === 'trip'
    ? (await import('/src/store/tripStore.ts')).useTripStore.getState().tripName
    : (await import('/src/store/saveSlotStore.ts')).useSaveSlotStore.getState().labels[0], store.id);
}

async function waitHydrated(page) {
  await page.evaluate(async () => (await import('/src/store/persist/hydration.ts')).whenStoresHydrated());
}

async function waitForDurability(page, expectedFailure) {
  await page.waitForFunction(async (failureExpected) => {
    const snapshot = (await import('/src/store/persist/durability.ts')).getPersistDurabilitySnapshot().split(':').map(Number);
    return snapshot[0] === 0 && (failureExpected ? snapshot[1] > 0 : snapshot[1] === 0);
  }, expectedFailure, { timeout: 10000 });
}

async function feedbackText(page) {
  return page.evaluate(async () => {
    const { useToastStore } = await import('/src/store/toastStore.ts');
    return useToastStore.getState().toasts.map((toast) => `${toast.title} ${toast.message ?? ''}`.trim().toLowerCase()).filter(Boolean);
  });
}

async function waitForToast(page, expectedText) {
  await page.waitForFunction(() => typeof window.__tripStorageCapturedFeedback === 'string', null, { timeout: 8000 });
  const serializedToasts = await page.evaluate(() => window.__tripStorageCapturedFeedback);
  try { return JSON.parse(serializedToasts); }
  catch { return []; }
}

async function armToastCapture(page, expectedText) {
  await page.evaluate(async (text) => {
    const { useToastStore } = await import('/src/store/toastStore.ts');
    window.__tripStorageCapturedFeedback = undefined;
    let unsubscribe = () => {};
    const capture = (state) => {
      const toasts = state.toasts.map((toast) => `${toast.title} ${toast.message ?? ''}`.trim().toLowerCase());
      if (toasts.some((toast) => toast.includes(text))) {
        window.__tripStorageCapturedFeedback = JSON.stringify(toasts);
        unsubscribe();
      }
    };
    unsubscribe = useToastStore.subscribe(capture);
    capture(useToastStore.getState());
  }, expectedText);
}

async function allowOnlyOrigin(context, appOrigin) {
  await context.route('**/*', (route) => new URL(route.request().url()).origin === new URL(appOrigin).origin || ['data:', 'blob:'].includes(new URL(route.request().url()).protocol) ? route.continue() : route.abort());
}

function record(condition, message) {
  if (!condition) assertionFailures.push(message);
}

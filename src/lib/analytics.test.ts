import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeAnalytics, loadAnalyticsScript, trackPageView } from '@/lib/analytics';

describe('analytics helpers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    document.head.querySelector('#travel-toolkit-ga-script')?.remove();
    delete window.gtag;
    delete window.__travelToolkitGaInitialized;
  });

  it('loads analytics script once for a provided measurement id', async () => {
    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      const appended = Element.prototype.appendChild.call(document.head, node);
      const element = node as HTMLScriptElement;
      element.onload?.(new Event('load'));
      return appended;
    });

    await loadAnalyticsScript('G-TEST1234');

    const script = document.getElementById('travel-toolkit-ga-script') as HTMLScriptElement | null;
    expect(script).toBeTruthy();
    expect(script?.src).toContain('googletagmanager.com/gtag/js?id=G-TEST1234');

    await loadAnalyticsScript('G-TEST1234');
    expect(document.querySelectorAll('#travel-toolkit-ga-script')).toHaveLength(1);

    appendSpy.mockRestore();
  });

  it('does not add a script element when id is missing', async () => {
    await loadAnalyticsScript('');
    expect(document.getElementById('travel-toolkit-ga-script')).toBeNull();
  });

  it('does not initialize analytics outside production', async () => {
    vi.stubEnv('PROD', false);

    await expect(initializeAnalytics(() => true)).resolves.toBe(false);
    expect(document.getElementById('travel-toolkit-ga-script')).toBeNull();
    expect(window.__travelToolkitGaInitialized).toBeUndefined();
  });

  it('pushes Arguments objects (not arrays) onto dataLayer so gtag.js processes them', async () => {
    vi.resetModules();
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST1234');
    window.dataLayer = [];

    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      const appended = Element.prototype.appendChild.call(document.head, node);
      const element = node as HTMLScriptElement;
      element.onload?.(new Event('load'));
      return appended;
    });

    const analytics = await import('@/lib/analytics');
    await expect(analytics.initializeAnalytics(() => true)).resolves.toBe(true);

    const layer = window.dataLayer ?? [];
    expect(layer.length).toBeGreaterThanOrEqual(2);
    for (const entry of layer) {
      expect(Array.isArray(entry)).toBe(false);
      expect(Object.prototype.toString.call(entry)).toBe('[object Arguments]');
    }

    const configEntry = layer.find((entry) => (entry as ArrayLike<unknown>)[0] === 'config') as
      | ArrayLike<unknown>
      | undefined;
    expect(configEntry).toBeDefined();
    expect(configEntry?.[1]).toBe('G-TEST1234');

    appendSpy.mockRestore();
    delete window.dataLayer;
  });

  it('dispatches page_view when initialized', () => {
    const gtagSpy = vi.fn();
    window.gtag = gtagSpy;
    window.__travelToolkitGaInitialized = true;

    trackPageView('/trip?currency=EUR', 'Trip Cost | Travel Toolkit');

    expect(gtagSpy).toHaveBeenCalledTimes(1);
    expect(gtagSpy).toHaveBeenCalledWith(
      'event',
      'page_view',
      expect.objectContaining({
        page_path: '/trip?currency=EUR',
        page_title: 'Trip Cost | Travel Toolkit',
      }),
    );
  });

  it('does not dispatch page_view before initialization', () => {
    const gtagSpy = vi.fn();
    window.gtag = gtagSpy;
    window.__travelToolkitGaInitialized = false;

    trackPageView('/trip');

    expect(gtagSpy).not.toHaveBeenCalled();
  });
});

describe('analytics consent-guarded initialization', () => {
  type Pending = HTMLScriptElement[];

  // Appends scripts without loading anything; tests settle them by hand.
  function mockScriptRequests(): { scripts: Pending; restore: () => void } {
    const scripts: Pending = [];
    const spy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      scripts.push(node as HTMLScriptElement);
      return Element.prototype.appendChild.call(document.head, node);
    });
    return { scripts, restore: () => spy.mockRestore() };
  }

  async function loadModule() {
    vi.resetModules();
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST1234');
    window.dataLayer = [];
    return import('@/lib/analytics');
  }

  const queued = () => (window.dataLayer ?? []).map((entry) => (entry as ArrayLike<unknown>)[0]);

  beforeEach(() => {
    document.head.querySelector('#travel-toolkit-ga-script')?.remove();
    delete window.gtag;
    delete window.__travelToolkitGaInitialized;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    delete window.dataLayer;
  });

  it('refuses to request the script or queue commands without consent', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();

    await expect(analytics.initializeAnalytics(() => false)).resolves.toBe(false);
    await expect(analytics.initializeAnalytics(undefined as never)).resolves.toBe(false);

    expect(scripts).toHaveLength(0);
    expect(window.dataLayer).toHaveLength(0);
    restore();
  });

  it('queues nothing when consent is withdrawn while the script is loading', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();
    let granted = true;

    const pending = analytics.initializeAnalytics(() => granted);
    expect(scripts).toHaveLength(1);
    granted = false;
    scripts[0]!.onload?.(new Event('load'));

    await expect(pending).resolves.toBe(false);
    expect(window.dataLayer).toHaveLength(0);
    expect(window.__travelToolkitGaInitialized).toBeUndefined();
    restore();
  });

  it('initializes once for concurrent callers sharing one script request', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();

    const first = analytics.initializeAnalytics(() => true);
    const second = analytics.initializeAnalytics(() => true);
    expect(scripts).toHaveLength(1);
    scripts[0]!.onload?.(new Event('load'));

    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(queued().filter((name) => name === 'js')).toHaveLength(1);
    expect(queued().filter((name) => name === 'config')).toHaveLength(1);
    restore();
  });

  it('initializes after reaccepting during an in-flight load when an earlier caller was withdrawn', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();
    let granted = true;

    const stale = analytics.initializeAnalytics(() => granted);
    granted = false;
    granted = true;
    const fresh = analytics.initializeAnalytics(() => granted);
    expect(scripts).toHaveLength(1);
    scripts[0]!.onload?.(new Event('load'));

    await expect(Promise.all([stale, fresh])).resolves.toEqual([true, true]);
    expect(queued().filter((name) => name === 'config')).toHaveLength(1);
    restore();
  });

  it('removes a failed script and retries with a fresh request', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();

    const failed = analytics.initializeAnalytics(() => true);
    scripts[0]!.onerror?.(new Event('error'));
    await expect(failed).rejects.toThrow('Failed to load Google Analytics script');
    expect(document.getElementById('travel-toolkit-ga-script')).toBeNull();
    expect(window.dataLayer).toHaveLength(0);

    const retry = analytics.initializeAnalytics(() => true);
    expect(scripts).toHaveLength(2);
    scripts[1]!.onload?.(new Event('load'));
    await expect(retry).resolves.toBe(true);
    expect(queued().filter((name) => name === 'config')).toHaveLength(1);
    restore();
  });

  it('reuses a loaded script without a second request', async () => {
    const analytics = await loadModule();
    const { scripts, restore } = mockScriptRequests();

    const first = analytics.initializeAnalytics(() => true);
    scripts[0]!.onload?.(new Event('load'));
    await first;
    await analytics.loadAnalyticsScript();
    await expect(analytics.initializeAnalytics(() => true)).resolves.toBe(true);

    expect(scripts).toHaveLength(1);
    expect(queued().filter((name) => name === 'config')).toHaveLength(1);
    restore();
  });
});

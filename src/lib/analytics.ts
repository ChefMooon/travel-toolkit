type GtagCommand = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagCommand;
    __travelToolkitGaInitialized?: boolean;
  }
}

const GA_SCRIPT_ID = 'travel-toolkit-ga-script';
const MEASUREMENT_ID = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim() ?? '';

export function isAnalyticsConfigured(): boolean {
  return MEASUREMENT_ID.length > 0;
}

export function isAnalyticsEnabled(): boolean {
  return import.meta.env.PROD && isAnalyticsConfigured();
}

let scriptPromise: Promise<void> | null = null;

export async function loadAnalyticsScript(measurementId = MEASUREMENT_ID): Promise<void> {
  if (!measurementId) {
    return;
  }

  const existing = document.getElementById(GA_SCRIPT_ID);
  if (scriptPromise && existing) {
    return scriptPromise;
  }
  if (existing?.dataset.loaded === 'true') {
    return;
  }

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.id = GA_SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => {
      // Drop the failed node and promise so a later call can retry.
      script.remove();
      if (scriptPromise === promise) {
        scriptPromise = null;
      }
      reject(new Error('Failed to load Google Analytics script'));
    };
    existing?.remove();
    document.head.appendChild(script);
  });
  scriptPromise = promise;
  return promise;
}

/**
 * Loads gtag.js and configures it only while `isConsentGranted` still returns true.
 * The callback is read at call time, before requesting the script and again after the
 * awaited load. A script request that has already started cannot be unsent, so the
 * post-load check only prevents js/config calls from being queued after withdrawal.
 */
export async function initializeAnalytics(isConsentGranted: () => boolean): Promise<boolean> {
  if (!isAnalyticsEnabled() || typeof isConsentGranted !== 'function' || !isConsentGranted()) {
    return false;
  }

  if (window.__travelToolkitGaInitialized) {
    return true;
  }

  await loadAnalyticsScript();

  // Consent may have been withdrawn while the script loaded, or another caller may have
  // finished configuring; both checks run synchronously with the configuration below.
  if (!isConsentGranted()) {
    return false;
  }
  if (window.__travelToolkitGaInitialized) {
    return true;
  }

  window.dataLayer = window.dataLayer ?? [];
  const gtag: GtagCommand = function gtag() {
    // gtag.js requires the Arguments object, not an array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };

  window.gtag = gtag;
  gtag('js', new Date());
  gtag('config', MEASUREMENT_ID, { send_page_view: false });

  window.__travelToolkitGaInitialized = true;
  return true;
}

export function trackPageView(pagePath: string, pageTitle = document.title): void {
  if (!window.__travelToolkitGaInitialized || !window.gtag) {
    return;
  }

  window.gtag('event', 'page_view', {
    page_title: pageTitle,
    page_location: window.location.href,
    page_path: pagePath,
  });
}

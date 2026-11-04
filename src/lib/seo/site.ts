export const SITE_ORIGIN = 'https://travel-toolkit.pages.dev';
export const SITE_NAME = 'Travel Toolkit';
export const DEFAULT_DESCRIPTION =
  'Plan shared trip costs, convert currencies, track time zones, and check destination forecasts with Travel Toolkit.';
export const SHARE_IMAGE_PATH = '/travel-toolkit-512x512.png';
export const LOGO_PATH = '/travel-toolkit-512x512.png';

/** The one place that defines the '<Page> | <Brand>' document title format. */
export function composeTitle(pageTerm: string, brand: string = SITE_NAME): string {
  return `${pageTerm} | ${brand}`;
}

/** Builds an absolute URL. The home path keeps its slash; other paths never end in one. */
export function absoluteUrl(path: string, origin: string = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, '');
  const normalized = path.replace(/\/+$/, '');
  if (normalized === '') {
    return `${base}/`;
  }
  return `${base}${normalized.startsWith('/') ? '' : '/'}${normalized}`;
}

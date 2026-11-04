import { TOOLS } from '@/lib/tools';
import { blogPosts } from '@/lib/blogPosts';
import { composeTitle } from '@/lib/seo/site';
import type { TranslationKey } from '@/i18n';

type Translate = (key: TranslationKey) => string;

const APP_TITLE = 'Travel Toolkit';
const ENGLISH_ROUTE_TERMS: Partial<Record<TranslationKey, string>> = { travelToolkit: APP_TITLE, blog: 'Blog', pageNotFoundDocumentTitle: 'Page Not Found', routeError: 'Route Error', toolTripCost: 'Trip Cost', toolCurrency: 'Currency Converter', toolTimezone: 'Timezone Tracker', toolUnits: 'Unit Converter', toolForecast: 'Destination Forecast', toolCountdown: 'Travel Countdown' };
const PAGE_NOT_FOUND_TITLE = 'pageNotFoundDocumentTitle';
const ROUTE_TITLES: Record<string, string> = Object.fromEntries(
  TOOLS.map((tool) => [tool.route, tool.label]),
);

export function getRouteTitle(pathname: string, t: Translate = (key) => ENGLISH_ROUTE_TERMS[key] ?? key): string {
  if (pathname === '/' || pathname === '') {
    return t('travelToolkit');
  }

  if (pathname === '/blog' || pathname === '/blog/') {
    return composeTitle(t('blog'), t('travelToolkit'));
  }

  if (pathname.startsWith('/blog/')) {
    const slug = pathname.slice('/blog/'.length).replace(/\/$/, '');
    const post = blogPosts.find((candidate) => candidate.slug === slug);

    return composeTitle(post ? post.title : t(PAGE_NOT_FOUND_TITLE), t('travelToolkit'));
  }

  const toolTitle = ROUTE_TITLES[pathname];
  if (toolTitle) {
    const key: Record<string, TranslationKey> = { 'Trip Cost': 'toolTripCost', 'Currency Converter': 'toolCurrency', 'Timezone Tracker': 'toolTimezone', 'Unit Converter': 'toolUnits', 'Destination Forecast': 'toolForecast', 'Travel Countdown': 'toolCountdown' };
    return composeTitle(t(key[toolTitle] ?? 'travelToolkit'), t('travelToolkit'));
  }

  if (pathname === '/__not-found') {
    return composeTitle(t(PAGE_NOT_FOUND_TITLE), t('travelToolkit'));
  }

  if (pathname === '/__route-error') {
    return composeTitle(t('routeError'), t('travelToolkit'));
  }

  return t('travelToolkit');
}

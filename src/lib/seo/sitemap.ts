import type { RouteMeta } from '@/lib/seo/routeMeta';
import { SITE_ORIGIN, absoluteUrl } from '@/lib/seo/site';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemap(routes: RouteMeta[], origin: string = SITE_ORIGIN): string {
  const seen = new Set<string>();
  const entries: string[] = [];

  for (const route of routes) {
    const loc = absoluteUrl(route.path, origin);
    if (seen.has(loc)) {
      continue;
    }
    seen.add(loc);
    const lastmod =
      route.kind === 'blog-post' && route.post
        ? `\n    <lastmod>${escapeXml(route.post.publishedAt.slice(0, 10))}</lastmod>`
        : '';
    entries.push(`  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod}\n  </url>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

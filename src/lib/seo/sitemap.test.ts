import { describe, expect, it } from 'vitest';
import { buildSitemap } from '@/lib/seo/sitemap';
import { fixtureRoutes } from '@/lib/seo/testFixtures';

describe('buildSitemap', () => {
  const xml = buildSitemap(fixtureRoutes);

  it('lists every route exactly once', () => {
    for (const route of fixtureRoutes) {
      const loc = route.path === '/' ? 'https://travel-toolkit.pages.dev/' : `https://travel-toolkit.pages.dev${route.path}`;
      expect(xml.split(`<loc>${loc}</loc>`)).toHaveLength(2);
    }
    expect(xml.match(/<url>/g)).toHaveLength(fixtureRoutes.length);
  });

  it('adds lastmod only for posts', () => {
    expect(xml.match(/<lastmod>/g)).toHaveLength(2);
    expect(xml).toContain('<loc>https://travel-toolkit.pages.dev/blog/first-post</loc>\n    <lastmod>2026-01-02</lastmod>');
    expect(xml).toContain('<lastmod>2026-02-03</lastmod>');
    expect(xml).not.toContain('?tag');
  });

  it('is a well-formed urlset', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  });
});

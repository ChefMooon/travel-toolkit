import { describe, expect, it } from 'vitest';
import { buildJsonLd, serializeJsonLd } from '@/lib/seo/jsonLd';
import { fixtureRoutes, routeByPath } from '@/lib/seo/testFixtures';

function types(path: string): unknown[] {
  return buildJsonLd(routeByPath(path)).map((item) => item['@type']);
}

describe('buildJsonLd', () => {
  it('uses expected types per route kind', () => {
    expect(types('/')).toEqual(['WebSite']);
    expect(types('/trip')).toEqual(['WebApplication', 'BreadcrumbList']);
    expect(types('/blog')).toEqual(['Blog', 'BreadcrumbList']);
    expect(types('/blog/first-post')).toEqual(['BlogPosting', 'BreadcrumbList']);
  });

  it('describes a tool as a web application without pricing claims', () => {
    const [app] = buildJsonLd(routeByPath('/trip'));
    expect(app).toMatchObject({
      name: 'Trip Cost',
      url: 'https://travel-toolkit.pages.dev/trip',
      applicationCategory: 'TravelApplication',
      operatingSystem: 'Any',
    });
    expect(app).not.toHaveProperty('offers');
  });

  it('describes a post', () => {
    const [post, crumbs] = buildJsonLd(routeByPath('/blog/first-post'));
    expect(post).toMatchObject({
      headline: 'First Post',
      datePublished: '2026-01-02T00:00:00Z',
      dateModified: '2026-01-02T00:00:00Z',
      keywords: 'news',
      url: 'https://travel-toolkit.pages.dev/blog/first-post',
      author: { '@type': 'Organization', name: 'Travel Toolkit' },
      publisher: {
        '@type': 'Organization',
        logo: { url: 'https://travel-toolkit.pages.dev/travel-toolkit-512x512.png' },
      },
    });
    expect((crumbs?.itemListElement as unknown[]).length).toBe(3);
  });

  it('serialises valid JSON with no raw "<"', () => {
    for (const route of fixtureRoutes) {
      for (const item of buildJsonLd(route)) {
        const text = serializeJsonLd(item);
        expect(text).not.toContain('<');
        expect(JSON.parse(text)).toEqual(item);
      }
    }
  });
});

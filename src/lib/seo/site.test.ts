import { describe, expect, it } from 'vitest';
import { blogPosts } from '@/lib/blogPosts';
import { getRouteTitle } from '@/lib/routeTitles';
import { absoluteUrl } from '@/lib/seo/site';
import { buildRouteMetas, formatPageTitle } from '@/lib/seo/routeMeta';
import { fixturePosts, fixtureRoutes, routeByPath } from '@/lib/seo/testFixtures';

describe('absoluteUrl', () => {
  it('keeps the slash for home and strips it elsewhere', () => {
    expect(absoluteUrl('/')).toBe('https://travel-toolkit.pages.dev/');
    expect(absoluteUrl('/trip')).toBe('https://travel-toolkit.pages.dev/trip');
    expect(absoluteUrl('/trip/')).toBe('https://travel-toolkit.pages.dev/trip');
    expect(absoluteUrl('/blog', 'https://example.test/')).toBe('https://example.test/blog');
  });
});

describe('buildRouteMetas descriptions', () => {
  it('collapses multi-line post summaries to a single line', () => {
    const [post] = fixturePosts;
    const routes = buildRouteMetas([{ ...post!, summary: 'Line one\n  line two\n' }]);
    expect(routes.find((route) => route.kind === 'blog-post')?.description).toBe('Line one line two');
  });
});

describe('buildRouteMetas', () => {
  it('lists home, tools, blog index, and posts with current title format', () => {
    expect(fixtureRoutes.map((route) => route.path)).toEqual([
      '/',
      '/trip',
      '/currency',
      '/blog',
      '/blog/second-post',
      '/blog/first-post',
    ]);
    expect(routeByPath('/').title).toBe('Travel Toolkit');
    expect(routeByPath('/trip').title).toBe('Trip Cost | Travel Toolkit');
    expect(routeByPath('/blog').title).toBe('Blog | Travel Toolkit');
    expect(routeByPath('/blog/first-post').description).toBe('The first summary.');
    expect(formatPageTitle('X')).toBe('X | Travel Toolkit');
  });

  it('matches the client route titles in English', () => {
    for (const route of buildRouteMetas(blogPosts)) {
      expect(getRouteTitle(route.path)).toBe(route.title);
    }
  });

  it('defaults to the real tools', () => {
    const metas = buildRouteMetas(fixturePosts);
    expect(metas.filter((route) => route.kind === 'tool')).toHaveLength(6);
  });
});

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRouteHtml } from '../src/lib/seo/html';
import { buildRouteMetas } from '../src/lib/seo/routeMeta';
import { fixtureTemplate } from '../src/lib/seo/testFixtures';
import { assertTemplate, resolveOrigin, routeFile, updateRobots, verifyHtml } from './prerender.mjs';

const dist = path.join('x', 'dist');
const origin = 'https://travel-toolkit.pages.dev';

describe('routeFile', () => {
  it('maps routes to slash-less files, never folder/index.html', () => {
    expect(routeFile('/', dist)).toBe(path.join(dist, 'index.html'));
    expect(routeFile('/trip', dist)).toBe(path.join(dist, 'trip.html'));
    expect(routeFile('/blog', dist)).toBe(path.join(dist, 'blog.html'));
    expect(routeFile('/blog/my-post', dist)).toBe(path.join(dist, 'blog', 'my-post.html'));
  });
});

describe('resolveOrigin', () => {
  it('uses the default, trims trailing slashes, and rejects non-http values', () => {
    expect(resolveOrigin(origin, {})).toBe(origin);
    expect(resolveOrigin(origin, { SITE_ORIGIN: '  ' })).toBe(origin);
    expect(resolveOrigin(origin, { SITE_ORIGIN: 'https://example.test///' })).toBe('https://example.test');
    expect(() => resolveOrigin(origin, { SITE_ORIGIN: 'example.test' })).toThrow(/http/);
  });
});

describe('assertTemplate', () => {
  it('fails once the marker is gone (already prerendered) or duplicated', () => {
    expect(() => assertTemplate(fixtureTemplate)).not.toThrow();
    expect(() => assertTemplate(fixtureTemplate.replace('<!--seo-head-->', ''))).toThrow(/already prerendered/);
    expect(() => assertTemplate(`${fixtureTemplate}<!--seo-head-->`)).toThrow(/already prerendered/);
  });
});

describe('updateRobots', () => {
  it('replaces an existing Sitemap line and appends one when missing', () => {
    const existing = 'User-agent: *\nAllow: /\n\nSitemap: https://travel-toolkit.pages.dev/sitemap.xml\n';
    expect(updateRobots(existing, 'https://example.test')).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://example.test/sitemap.xml\n'
    );
    expect(updateRobots('User-agent: *\nAllow: /\n', 'https://example.test')).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://example.test/sitemap.xml\n'
    );
  });
});

describe('verifyHtml', () => {
  const route = buildRouteMetas([]).find((candidate) => candidate.kind === 'tool');
  const template = fixtureTemplate.replace(
    '</head>',
    '<script>/* travel-toolkit-settings-data */</script></head>'
  );
  const html = buildRouteHtml(template, route, '<p>x</p>');

  it('accepts generated pages', () => {
    expect(() => verifyHtml(path.join('x', 'dist', 'trip.html'), html)).not.toThrow();
  });

  it('rejects duplicate canonicals, a missing fallback, and invalid JSON-LD', () => {
    const canonical = '<link rel="canonical" href="https://travel-toolkit.pages.dev/x" />';
    expect(() => verifyHtml('a.html', html.replace('</head>', `${canonical}</head>`))).toThrow(/canonical/);
    expect(() => verifyHtml('a.html', html.replace('id="prerender-fallback"', ''))).toThrow(/fallback/);
    expect(() =>
      verifyHtml('a.html', html.replace('<script type="application/ld+json">', '<script type="application/ld+json">{'))
    ).toThrow(/JSON-LD/);
  });
});

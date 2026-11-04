import { describe, expect, it } from 'vitest';
import { SEO_HEAD_MARKER, buildRouteHtml } from '@/lib/seo/html';
import { buildRouteMetas } from '@/lib/seo/routeMeta';

import indexHtml from '../index.html?raw';

function count(haystack: string, pattern: RegExp): number {
  return haystack.match(pattern)?.length ?? 0;
}

describe('index.html SEO shell', () => {
  it('satisfies the template contract', () => {
    expect(indexHtml.split(SEO_HEAD_MARKER).length - 1).toBe(1);
    expect(indexHtml.split('<div id="root"></div>').length - 1).toBe(1);
    expect(indexHtml).not.toContain('rel="canonical"');
  });

  it('renders a route page from the real shell', () => {
    const route = buildRouteMetas([]).find((candidate) => candidate.kind === 'tool');
    expect(route).toBeDefined();

    const html = buildRouteHtml(indexHtml, route!, '<p>x</p>');

    expect(count(html, /<title\b/g)).toBe(1);
    expect(count(html, /<link\b[^>]*rel="canonical"/g)).toBe(1);
    expect(count(html, /<meta\b[^>]*name="description"/g)).toBe(1);
    expect(html).toContain('travel-toolkit-settings-data');
    expect(indexHtml).toContain('<noscript>');
    expect(html.slice(html.search(/<body\b/i))).not.toContain('noscript');
    expect(html).toContain('<div id="prerender-fallback"><p>x</p></div>');
  });

  it('hides the static fallback visually for JS users and shows it without JS', () => {
    const head = indexHtml.slice(0, indexHtml.search(/<body\b/i));
    expect(head).toMatch(/<style>[^<]*#prerender-fallback\s*\{[^}]*position:\s*absolute/);
    expect(head).toMatch(/<noscript>\s*<style>[^<]*#prerender-fallback\s*\{[^}]*position:\s*static/);
  });
});

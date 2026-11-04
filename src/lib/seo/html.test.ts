import { describe, expect, it } from 'vitest';
import {
  buildPostBodyShell,
  buildRouteHtml,
  buildStaticBody,
  escapeHtml,
} from '@/lib/seo/html';
import {
  fixturePosts,
  fixtureRoutes,
  fixtureTemplate,
  routeByPath,
} from '@/lib/seo/testFixtures';

function render(path: string, body = '<p>x</p>'): string {
  return buildRouteHtml(fixtureTemplate, routeByPath(path), body);
}

describe('buildRouteHtml', () => {
  it('strips old tags and inserts a single set of new ones', () => {
    const html = render('/trip');
    expect(html).not.toContain('Old title');
    expect(html).not.toContain('old.example');
    expect(html).not.toContain('{"old":true}');
    expect(html).not.toContain('summary_large_image');
    expect(html).not.toContain('<!--seo-head-->');
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain('<title>Trip Cost | Travel Toolkit</title>');
    expect(html).toContain('<meta name="description" content="Calculate shared costs." />');
    expect(html).toContain('<meta property="og:type" content="website" />');
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
    expect(html).toContain(
      '<meta property="og:image" content="https://travel-toolkit.pages.dev/travel-toolkit-512x512.png" />'
    );
    expect(html).toContain('<meta property="og:locale" content="en_US" />');
    expect(html.match(/application\/ld\+json/g)).toHaveLength(2);
  });

  it('uses slash-less canonical for non-home and slash for home', () => {
    expect(render('/trip')).toContain(
      '<link rel="canonical" href="https://travel-toolkit.pages.dev/trip" />'
    );
    expect(render('/blog')).toContain('href="https://travel-toolkit.pages.dev/blog" />');
    expect(render('/')).toContain('<link rel="canonical" href="https://travel-toolkit.pages.dev/" />');
  });

  it('uses article og:type for posts', () => {
    expect(render('/blog/first-post')).toContain('<meta property="og:type" content="article" />');
  });

  it('puts the body in the prerender fallback inside root', () => {
    expect(render('/trip', '<h1>Hi</h1>')).toContain(
      '<div id="root"><div id="prerender-fallback"><h1>Hi</h1></div></div>'
    );
  });

  it('leaves the inline script and other tags byte-for-byte intact', () => {
    const html = render('/trip');
    expect(html).toContain("<script>document.documentElement.dataset.theme = 'dark';</script>");
    expect(html).toContain('<meta charset="UTF-8" />');
    expect(html).toContain('<html lang="en">');
  });

  it('removes body noscript blocks but keeps head ones', () => {
    const template = fixtureTemplate
      .replace('<!--seo-head-->', '<!--seo-head--><noscript><style>h{}</style></noscript>')
      .replace('<div id="root"></div>', '<div id="root"></div>\n    <noscript><p>Generic</p></noscript>');
    expect(template).toContain('<p>Generic</p>');
    const html = buildRouteHtml(template, routeByPath('/trip'), '<p>x</p>');
    expect(html).not.toContain('Generic');
    expect(html).toContain('<noscript><style>h{}</style></noscript>');
    expect(html).toContain('id="prerender-fallback"');
  });

  it('escapes special characters in head values', () => {
    const html = render('/blog/second-post');
    expect(html).toContain(
      '<title>Fish &amp; &lt;Chips&gt; &quot;Guide&quot; | Travel Toolkit</title>'
    );
    expect(html).toContain('content="It&#39;s &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot;"');
    const scripts = html.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g) ?? [];
    for (const script of scripts) {
      const inner = script.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
      expect(inner).not.toContain('<');
      expect(() => JSON.parse(inner)).not.toThrow();
    }
  });

  it('throws when the marker or root is missing or duplicated', () => {
    const route = routeByPath('/trip');
    const noMarker = fixtureTemplate.replace('<!--seo-head-->', '');
    const twoMarkers = fixtureTemplate.replace('<!--seo-head-->', '<!--seo-head--><!--seo-head-->');
    const noRoot = fixtureTemplate.replace('<div id="root"></div>', '');
    const twoRoots = fixtureTemplate.replace(
      '<div id="root"></div>',
      '<div id="root"></div><div id="root"></div>'
    );
    for (const template of [noMarker, twoMarkers, noRoot, twoRoots]) {
      expect(() => buildRouteHtml(template, route, '')).toThrow(Error);
    }
  });
});

describe('static bodies', () => {
  it('builds the home body with tools and latest posts', () => {
    const body = buildStaticBody(routeByPath('/'), fixtureRoutes, fixturePosts);
    expect(body).toContain('<h1>Travel Toolkit</h1>');
    expect(body).toContain('<a href="/trip">Trip Cost</a>: Calculate shared costs.');
    expect(body).toContain('<a href="/currency">Currency &amp; Rates</a>');
    expect(body).toContain('<a href="/blog/first-post">First Post</a>');
  });

  it('builds a tool body linking to other tools and the blog', () => {
    const body = buildStaticBody(routeByPath('/trip'), fixtureRoutes, fixturePosts);
    expect(body).toContain('<h1>Trip Cost</h1>');
    expect(body).toContain('<p>Calculate shared costs.</p>');
    expect(body).toContain('<a href="/currency">');
    expect(body).toContain('<a href="/blog">Blog</a>');
    expect(body).not.toContain('<a href="/trip">');
  });

  it('builds the blog index body', () => {
    const body = buildStaticBody(routeByPath('/blog'), fixtureRoutes, fixturePosts);
    expect(body).toContain('<h1>Blog</h1>');
    expect(body).toContain('<time datetime="2026-01-02">Jan 2, 2026</time>');
    expect(body).toContain('The first summary.');
    expect(body).toContain('&lt;Chips&gt;');
  });

  it('wraps post article html', () => {
    const body = buildPostBodyShell(routeByPath('/blog/first-post'), '<p>Article</p>');
    expect(body).toContain('<article>\n<h1>First Post</h1>');
    expect(body).toContain('<p>Article</p>');
    expect(body).toContain('<a href="/blog">');
  });

  it('escapes html', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

import { formatPostDate, type BlogPost } from '@/lib/blogPostParser';
import { buildJsonLd, serializeJsonLd } from '@/lib/seo/jsonLd';
import type { RouteMeta } from '@/lib/seo/routeMeta';
import {
  DEFAULT_DESCRIPTION,
  SHARE_IMAGE_PATH,
  SITE_NAME,
  SITE_ORIGIN,
  absoluteUrl,
} from '@/lib/seo/site';

export const SEO_HEAD_MARKER = '<!--seo-head-->';
const ROOT_DIV = '<div id="root"></div>';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function requireOnce(template: string, needle: string, label: string): void {
  const count = template.split(needle).length - 1;
  if (count !== 1) {
    throw new Error(`SEO template must contain ${label} exactly once (found ${count}).`);
  }
}

const strippedTags: RegExp[] = [
  /<title\b[^>]*>[\s\S]*?<\/title>[ \t]*\r?\n?/gi,
  /<meta\b[^>]*\bname=["']description["'][^>]*>[ \t]*\r?\n?/gi,
  /<link\b[^>]*\brel=["']canonical["'][^>]*>[ \t]*\r?\n?/gi,
  /<meta\b[^>]*\bproperty=["']og:[^"']*["'][^>]*>[ \t]*\r?\n?/gi,
  /<meta\b[^>]*\bname=["']twitter:[^"']*["'][^>]*>[ \t]*\r?\n?/gi,
  /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>[ \t]*\r?\n?/gi,
];

function buildHeadBlock(route: RouteMeta, origin: string): string {
  const title = escapeHtml(route.title);
  const description = escapeHtml(route.description);
  const url = escapeHtml(absoluteUrl(route.path, origin));
  const image = escapeHtml(absoluteUrl(SHARE_IMAGE_PATH, origin));
  const ogType = route.kind === 'blog-post' ? 'article' : 'website';

  const lines = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    ...buildJsonLd(route, origin).map(
      (item) => `<script type="application/ld+json">${serializeJsonLd(item)}</script>`
    ),
  ];

  return lines.join('\n    ');
}

export function buildRouteHtml(
  template: string,
  route: RouteMeta,
  bodyHtml: string,
  origin: string = SITE_ORIGIN
): string {
  requireOnce(template, SEO_HEAD_MARKER, `the ${SEO_HEAD_MARKER} marker`);
  requireOnce(template, ROOT_DIV, ROOT_DIV);

  let html = template;
  for (const pattern of strippedTags) {
    html = html.replace(pattern, '');
  }

  // The per-route static body already serves JS-less visitors, so drop the
  // generic <noscript> from the body (head noscript blocks are left alone).
  const bodyStart = html.search(/<body\b/i);
  if (bodyStart >= 0) {
    html =
      html.slice(0, bodyStart) +
      html.slice(bodyStart).replace(/[ \t]*<noscript\b[^>]*>[\s\S]*?<\/noscript>[ \t]*\r?\n?/gi, '');
  }

  const headBlock = buildHeadBlock(route, origin);
  return html
    .replace(SEO_HEAD_MARKER, () => headBlock)
    .replace(
      ROOT_DIV,
      () => `<div id="root"><div id="prerender-fallback">${bodyHtml}</div></div>`
    );
}

function link(path: string, text: string): string {
  return `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
}

function displayDate(publishedAt: string): string {
  return formatPostDate(publishedAt, 'en-US');
}

function postListItem(post: BlogPost): string {
  const date = post.publishedAt.slice(0, 10);
  return `<li>${link(`/blog/${post.slug}`, post.title)} <time datetime="${escapeHtml(date)}">${escapeHtml(displayDate(post.publishedAt))}</time><p>${escapeHtml(post.summary)}</p></li>`;
}

export function buildPostBodyShell(route: RouteMeta, articleHtml: string): string {
  const post = route.post;
  if (!post) {
    throw new Error(`Blog post route "${route.path}" is missing post data.`);
  }
  const date = post.publishedAt.slice(0, 10);
  return [
    '<article>',
    `<h1>${escapeHtml(post.title)}</h1>`,
    `<p><time datetime="${escapeHtml(date)}">${escapeHtml(displayDate(post.publishedAt))}</time></p>`,
    articleHtml,
    '</article>',
    `<p>${link('/blog', 'Back to blog')}</p>`,
  ].join('\n');
}

export function buildStaticBody(route: RouteMeta, routes: RouteMeta[], posts: BlogPost[]): string {
  const tools = routes.filter((candidate) => candidate.kind === 'tool');

  switch (route.kind) {
    case 'home':
      return [
        `<h1>${escapeHtml(SITE_NAME)}</h1>`,
        `<p>${escapeHtml(DEFAULT_DESCRIPTION)}</p>`,
        '<nav><ul>',
        ...tools.map(
          (tool) =>
            `<li>${link(tool.path, tool.toolLabel ?? tool.title)}: ${escapeHtml(tool.description)}</li>`
        ),
        '</ul></nav>',
        ...(posts.length > 0
          ? ['<h2>Latest posts</h2>', '<ul>', ...posts.slice(0, 3).map(postListItem), '</ul>']
          : []),
      ].join('\n');
    case 'tool':
      return [
        `<h1>${escapeHtml(route.toolLabel ?? route.title)}</h1>`,
        `<p>${escapeHtml(route.description)}</p>`,
        '<nav><ul>',
        ...tools
          .filter((tool) => tool.path !== route.path)
          .map((tool) => `<li>${link(tool.path, tool.toolLabel ?? tool.title)}</li>`),
        `<li>${link('/blog', 'Blog')}</li>`,
        '</ul></nav>',
      ].join('\n');
    case 'blog-index':
      return ['<h1>Blog</h1>', '<ul>', ...posts.map(postListItem), '</ul>'].join('\n');
    case 'blog-post':
      return buildPostBodyShell(route, '');
  }
}

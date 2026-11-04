import type { RouteMeta } from '@/lib/seo/routeMeta';
import { DEFAULT_DESCRIPTION, SITE_NAME, SITE_ORIGIN, absoluteUrl } from '@/lib/seo/site';

export function buildLlmsTxt(routes: RouteMeta[], origin: string = SITE_ORIGIN): string {
  const tools = routes
    .filter((route) => route.kind === 'tool')
    .map(
      (route) =>
        `- [${route.toolLabel ?? route.title}](${absoluteUrl(route.path, origin)}): ${route.description}`
    );
  const blog = routes
    .filter((route) => route.kind === 'blog-index' || route.kind === 'blog-post')
    .map((route) => {
      const label = route.post?.title ?? 'Blog';
      return `- [${label}](${absoluteUrl(route.path, origin)}): ${route.description}`;
    });

  return [
    `# ${SITE_NAME}`,
    '',
    `> ${DEFAULT_DESCRIPTION}`,
    '',
    '## Tools',
    '',
    ...tools,
    '',
    '## Blog',
    '',
    ...blog,
    '',
    '## Optional',
    '',
    `- [Sitemap](${origin.replace(/\/+$/, '')}/sitemap.xml)`,
    '',
  ].join('\n');
}

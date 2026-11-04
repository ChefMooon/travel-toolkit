import type { BlogPost } from '@/lib/blogPostParser';
import { buildRouteMetas } from '@/lib/seo/routeMeta';
import type { Tool } from '@/lib/tools';

export const fixturePosts: BlogPost[] = [
  {
    slug: 'second-post',
    title: 'Fish & <Chips> "Guide"',
    publishedAt: '2026-02-03T10:00:00Z',
    summary: `It's <b>bold</b> & "quoted"`,
    tags: ['news', 'tips'],
    content: 'Body',
  },
  {
    slug: 'first-post',
    title: 'First Post',
    publishedAt: '2026-01-02T00:00:00Z',
    summary: 'The first summary.',
    tags: ['news'],
    content: 'Body',
  },
];

export const fixtureTools: Pick<Tool, 'route' | 'label' | 'description'>[] = [
  { route: '/trip', label: 'Trip Cost', description: 'Calculate shared costs.' },
  { route: '/currency', label: 'Currency & Rates', description: 'Convert currencies.' },
];

export const fixtureRoutes = buildRouteMetas(fixturePosts, fixtureTools);

export function routeByPath(path: string) {
  const route = fixtureRoutes.find((candidate) => candidate.path === path);
  if (!route) {
    throw new Error(`No fixture route ${path}`);
  }
  return route;
}

export const fixtureTemplate = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Old title</title>
    <meta name="description" content="old" />
    <link rel="canonical" href="https://old.example/" />
    <meta property="og:title" content="old" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">{"old":true}</script>
    <script>document.documentElement.dataset.theme = 'dark';</script>
    <!--seo-head-->
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

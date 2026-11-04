import type { BlogPost } from '@/lib/blogPostParser';
import { TOOLS, type Tool } from '@/lib/tools';
import { DEFAULT_DESCRIPTION, SITE_NAME, composeTitle } from '@/lib/seo/site';

export type RouteKind = 'home' | 'tool' | 'blog-index' | 'blog-post';

export interface RouteMeta {
  path: string;
  kind: RouteKind;
  title: string;
  description: string;
  /** Tool label, set for tool routes. */
  toolLabel?: string;
  /** Post data, set for blog-post routes. */
  post?: BlogPost;
}

export const BLOG_INDEX_DESCRIPTION = 'Release notes and updates from Travel Toolkit.';

/** Single place that defines how a page term is turned into a document title. */
export function formatPageTitle(pageTerm?: string): string {
  return pageTerm ? composeTitle(pageTerm) : SITE_NAME;
}

export function buildRouteMetas(
  posts: BlogPost[],
  tools: Pick<Tool, 'route' | 'label' | 'description'>[] = TOOLS
): RouteMeta[] {
  return [
    { path: '/', kind: 'home', title: formatPageTitle(), description: DEFAULT_DESCRIPTION },
    ...tools.map(
      (tool): RouteMeta => ({
        path: tool.route,
        kind: 'tool',
        title: formatPageTitle(tool.label),
        description: tool.description,
        toolLabel: tool.label,
      })
    ),
    {
      path: '/blog',
      kind: 'blog-index',
      title: formatPageTitle('Blog'),
      description: BLOG_INDEX_DESCRIPTION,
    },
    ...posts.map(
      (post): RouteMeta => ({
        path: `/blog/${post.slug}`,
        kind: 'blog-post',
        title: formatPageTitle(post.title),
        // Frontmatter summaries may span lines; meta tags and llms.txt need one line.
        description: post.summary.replace(/\s+/g, ' ').trim(),
        post,
      })
    ),
  ];
}

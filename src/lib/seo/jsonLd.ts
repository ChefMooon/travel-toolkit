import type { RouteMeta } from '@/lib/seo/routeMeta';
import { LOGO_PATH, SITE_NAME, SITE_ORIGIN, absoluteUrl } from '@/lib/seo/site';

export type JsonLdObject = Record<string, unknown>;

function breadcrumbs(items: { name: string; path: string }[], origin: string): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path, origin),
    })),
  };
}

export function buildJsonLd(route: RouteMeta, origin: string = SITE_ORIGIN): JsonLdObject[] {
  const url = absoluteUrl(route.path, origin);
  const home = { name: SITE_NAME, path: '/' };

  switch (route.kind) {
    case 'home':
      return [{ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url }];
    case 'tool': {
      const name = route.toolLabel ?? route.title;
      return [
        {
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name,
          url,
          description: route.description,
          applicationCategory: 'TravelApplication',
          operatingSystem: 'Any',
          inLanguage: 'en',
        },
        breadcrumbs([home, { name, path: route.path }], origin),
      ];
    }
    case 'blog-index':
      return [
        {
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: `${SITE_NAME} Blog`,
          url,
          description: route.description,
        },
        breadcrumbs([home, { name: 'Blog', path: '/blog' }], origin),
      ];
    case 'blog-post': {
      const post = route.post;
      if (!post) {
        throw new Error(`Blog post route "${route.path}" is missing post data.`);
      }
      const organization = {
        '@type': 'Organization',
        name: SITE_NAME,
        logo: { '@type': 'ImageObject', url: absoluteUrl(LOGO_PATH, origin) },
      };
      return [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.summary,
          datePublished: post.publishedAt,
          dateModified: post.publishedAt,
          url,
          mainEntityOfPage: url,
          keywords: post.tags.join(', '),
          inLanguage: 'en',
          author: organization,
          publisher: organization,
        },
        breadcrumbs(
          [home, { name: 'Blog', path: '/blog' }, { name: post.title, path: route.path }],
          origin
        ),
      ];
    }
  }
}

/** Serialises JSON for embedding inside a <script> tag ('<' is escaped). */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

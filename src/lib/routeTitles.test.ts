import { describe, expect, it } from 'vitest';
import { getRouteTitle } from '@/lib/routeTitles';
import { blogPosts } from '@/lib/blogPosts';

describe('route titles', () => {
  it('returns the app title for the home route', () => {
    expect(getRouteTitle('/')).toBe('Travel Toolkit');
  });

  it('returns friendly titles for tool routes', () => {
    expect(getRouteTitle('/trip')).toBe('Trip Cost | Travel Toolkit');
    expect(getRouteTitle('/currency')).toBe('Currency Converter | Travel Toolkit');
    expect(getRouteTitle('/timezone')).toBe('Timezone Tracker | Travel Toolkit');
    expect(getRouteTitle('/forecast')).toBe('Destination Forecast | Travel Toolkit');
  });

  it('uses the blog title and published-post metadata for blog routes', () => {
    expect(getRouteTitle('/blog')).toBe('Blog | Travel Toolkit');

    const post = blogPosts[0];

    if (!post) {
      throw new Error('Expected at least one published blog post for title coverage.');
    }

    expect(getRouteTitle(`/blog/${post.slug}`)).toBe(`${post.title} | Travel Toolkit`);
  });

  it('uses the not-found title for unknown blog slugs', () => {
    expect(getRouteTitle('/blog/not-a-published-post')).toBe(
      'Page Not Found | Travel Toolkit',
    );
  });

  it('falls back to the app title for unknown routes', () => {
    expect(getRouteTitle('/unknown')).toBe('Travel Toolkit');
  });
});
import { describe, expect, it } from 'vitest';
import { buildLlmsTxt } from '@/lib/seo/llmsTxt';
import { fixtureRoutes } from '@/lib/seo/testFixtures';
import { DEFAULT_DESCRIPTION } from '@/lib/seo/site';

describe('buildLlmsTxt', () => {
  const text = buildLlmsTxt(fixtureRoutes);

  it('has the required structure', () => {
    const lines = text.split('\n');
    expect(lines[0]).toBe('# Travel Toolkit');
    expect(lines[2]).toBe(`> ${DEFAULT_DESCRIPTION}`);
    expect(text).toContain('## Tools\n');
    expect(text).toContain('## Blog\n');
    expect(text).toContain('## Optional\n');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('lists tools, blog, posts, and the sitemap', () => {
    expect(text).toContain('- [Trip Cost](https://travel-toolkit.pages.dev/trip): Calculate shared costs.');
    expect(text).toContain('- [Blog](https://travel-toolkit.pages.dev/blog): Release notes and updates from Travel Toolkit.');
    expect(text).toContain('- [First Post](https://travel-toolkit.pages.dev/blog/first-post): The first summary.');
    expect(text).toContain('- [Sitemap](https://travel-toolkit.pages.dev/sitemap.xml)');
  });
});

import { activeLocale } from '@/i18n/format';
import { formatPostDate, loadBlogPosts } from '@/lib/blogPostParser';

export { parseBlogPost, loadBlogPosts, type BlogPost } from '@/lib/blogPostParser';

export function getBlogPostDisplayDate(publishedAt: string): string {
  return formatPostDate(publishedAt, activeLocale());
}

const markdownFiles = import.meta.glob<string>('../content/blog/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
});

export const blogPosts = loadBlogPosts(markdownFiles);

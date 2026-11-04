// Post-build step: writes one static HTML file per route plus sitemap.xml and llms.txt into dist/.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '<!--seo-head-->';
const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), '..');
const distDir = path.join(root, 'dist');
const blogDir = path.join(root, 'src', 'content', 'blog');

export function countOf(haystack, needle) {
  return haystack.split(needle).length - 1;
}

export function resolveOrigin(defaultOrigin, env = process.env) {
  const raw = env.SITE_ORIGIN?.trim();
  if (!raw) return defaultOrigin;
  if (!/^https?:\/\//.test(raw)) {
    throw new Error(`SITE_ORIGIN must start with http:// or https:// (got "${raw}").`);
  }
  return raw.replace(/\/+$/, '');
}

export function routeFile(routePath, dir = distDir) {
  if (routePath === '/') return path.join(dir, 'index.html');
  return path.join(dir, ...routePath.split('/').filter(Boolean)) + '.html';
}

export function assertTemplate(template) {
  if (countOf(template, MARKER) !== 1) {
    throw new Error(
      `run \`vite build\` first; dist/index.html is missing the ${MARKER} marker or was already prerendered.`
    );
  }
}

export function updateRobots(robots, origin) {
  const line = `Sitemap: ${origin}/sitemap.xml`;
  if (/^Sitemap:.*$/m.test(robots)) return robots.replace(/^Sitemap:.*$/m, line);
  return `${robots.replace(/\s*$/, '')}\n\n${line}\n`;
}

export function verifyHtml(file, html) {
  const rel = path.relative(root, file);
  const fail = (msg) => {
    throw new Error(`Self-check failed for ${rel}: ${msg}`);
  };
  if (countOf(html, '<link rel="canonical"') !== 1) fail('expected exactly one canonical link');
  if (countOf(html, '<title>') !== 1) fail('expected exactly one <title>');
  if (!html.includes('travel-toolkit-settings-data')) fail('inline theme script missing');
  if (!html.includes('id="prerender-fallback"')) fail('prerender fallback missing');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (blocks.length < 1) fail('no JSON-LD block');
  for (const block of blocks) {
    try {
      JSON.parse(block[1]);
    } catch (error) {
      fail(`invalid JSON-LD (${error.message})`);
    }
  }
}

async function main() {
  const indexPath = path.join(distDir, 'index.html');
  if (!existsSync(indexPath)) {
    throw new Error('dist/index.html not found; run `vite build` first.');
  }
  const template = await readFile(indexPath, 'utf8');
  assertTemplate(template);

  const { createServer } = await import('vite');
  const server = await createServer({
    root,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const {
      buildRouteMetas,
      buildRouteHtml,
      buildStaticBody,
      buildPostBodyShell,
      buildSitemap,
      buildLlmsTxt,
      SITE_ORIGIN,
      TOOLS,
      loadBlogPosts,
    } = await server.ssrLoadModule('/src/lib/seo/prerenderEntry.ts');

    const { default: ReactMarkdown, defaultUrlTransform } = await import('react-markdown');
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');

    const origin = resolveOrigin(SITE_ORIGIN);

    const files = {};
    for (const name of (await readdir(blogDir)).filter((n) => n.endsWith('.md')).sort()) {
      files[`/src/content/blog/${name}`] = await readFile(path.join(blogDir, name), 'utf8');
    }
    const posts = loadBlogPosts(files);
    const routes = buildRouteMetas(posts, TOOLS);

    // Mirrors src/components/BlogMarkdown.tsx.
    const renderArticle = (content) =>
      renderToStaticMarkup(
        createElement(
          'div',
          { className: 'blog-markdown' },
          createElement(ReactMarkdown, { urlTransform: defaultUrlTransform }, content)
        )
      );

    const outputs = routes.map((route) => {
      const bodyHtml =
        route.kind === 'blog-post'
          ? buildPostBodyShell(route, renderArticle(route.post.content))
          : buildStaticBody(route, routes, posts);
      return { file: routeFile(route.path), html: buildRouteHtml(template, route, bodyHtml, origin) };
    });
    const sitemap = buildSitemap(routes, origin);
    const llms = buildLlmsTxt(routes, origin);

    // Validate everything before writing anything.
    for (const { file, html } of outputs) verifyHtml(file, html);
    const locCount = countOf(sitemap, '<loc>');
    if (locCount !== routes.length) {
      throw new Error(`Sitemap has ${locCount} <loc> entries for ${routes.length} routes.`);
    }

    // dist/index.html is the template, so it is written last: if any earlier write fails,
    // the marker is still present and the script can simply be re-run.
    const homeFile = routeFile('/');
    for (const { file, html } of outputs.filter((output) => output.file !== homeFile)) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, html, 'utf8');
    }
    await writeFile(path.join(distDir, 'sitemap.xml'), sitemap, 'utf8');
    await writeFile(path.join(distDir, 'llms.txt'), llms, 'utf8');
    const robotsPath = path.join(distDir, 'robots.txt');
    if (existsSync(robotsPath)) {
      await writeFile(robotsPath, updateRobots(await readFile(robotsPath, 'utf8'), origin), 'utf8');
    }
    for (const { file, html } of outputs.filter((output) => output.file === homeFile)) {
      await writeFile(file, html, 'utf8');
    }

    for (const { file } of outputs) {
      if (!existsSync(file)) throw new Error(`Missing output ${path.relative(root, file)}.`);
    }
    console.log(
      `prerender: ${outputs.length} routes (${posts.length} posts), sitemap.xml (${locCount} urls), llms.txt, origin ${origin}`
    );
  } finally {
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main().catch((error) => {
    console.error(`prerender: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
